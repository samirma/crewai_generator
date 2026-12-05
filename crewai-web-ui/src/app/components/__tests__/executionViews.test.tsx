import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ScriptLogViewer, { LOG_TAIL_LINES } from '../ScriptLogViewer';
import LiveCrewActivity from '../LiveCrewActivity';

describe('ScriptLogViewer', () => {
    const lines = Array.from({ length: LOG_TAIL_LINES + 500 }, (_, i) => `line ${i}`);

    it('renders only the tail of a long log until "Show all" is pressed', () => {
        render(<ScriptLogViewer lines={lines} isRunning />);
        const log = screen.getByTestId('script-log');
        expect(log.textContent?.split('\n')).toHaveLength(LOG_TAIL_LINES);
        expect(log.textContent).not.toContain('line 499\n');
        expect(log.textContent?.endsWith(`line ${lines.length - 1}`)).toBe(true);
        expect(screen.getByText(/500 earlier lines hidden/)).toBeInTheDocument();

        fireEvent.click(screen.getByText(`Show all ${lines.length} lines`));
        expect(screen.getByTestId('script-log').textContent?.split('\n')).toHaveLength(lines.length);
    });

    it('shows a waiting message before any output', () => {
        render(<ScriptLogViewer lines={[]} isRunning />);
        expect(screen.getByTestId('script-log')).toHaveTextContent('Waiting for script output...');
    });
});

describe('LiveCrewActivity', () => {
    const originalFetch = global.fetch;
    afterEach(() => { global.fetch = originalFetch; });

    it('shows "No activity log yet" when execution_log.json is missing', async () => {
        global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 404, text: async () => 'File not found' });
        render(<LiveCrewActivity isExecutingScript={false} projectName="demo" />);

        await waitFor(() => expect(screen.getByTestId('crew-activity-empty')).toHaveTextContent('No activity log yet'));
        expect(global.fetch).toHaveBeenCalledWith('/api/project-structure?file=execution_log.json&project=demo');
    });

    it('renders events from the existing JSONL shape', async () => {
        const jsonl = [
            JSON.stringify({ type: 'step', content: 'Thinking about the task' }),
            JSON.stringify({ type: 'task', content: 'Report written' }),
        ].join('\n');
        global.fetch = jest.fn().mockResolvedValue({ ok: true, status: 200, text: async () => jsonl });
        render(<LiveCrewActivity isExecutingScript={false} />);

        await waitFor(() => expect(screen.getAllByText('Thinking about the task').length).toBeGreaterThan(0));
        expect(screen.getAllByText('Report written').length).toBeGreaterThan(0);
        expect(screen.queryByTestId('crew-activity-empty')).not.toBeInTheDocument();
    });
});

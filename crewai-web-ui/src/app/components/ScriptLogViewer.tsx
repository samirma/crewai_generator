"use client";

import { useEffect, useMemo, useRef, useState } from 'react';

/** Only the tail is rendered by default: full logs of a crew run reach 30k+ lines / several MB. */
export const LOG_TAIL_LINES = 2000;

interface ScriptLogViewerProps {
  lines: string[];
  isRunning: boolean;
  downloadFileName?: string;
}

const buttonClass = "px-3 py-1 text-xs font-medium rounded-md bg-slate-200 text-slate-700 hover:bg-slate-300 dark:bg-slate-700 dark:text-slate-200 dark:hover:bg-slate-600 disabled:opacity-50 transition-colors";

const ScriptLogViewer = ({ lines, isRunning, downloadFileName = 'execution-log.txt' }: ScriptLogViewerProps) => {
  const [showAll, setShowAll] = useState(false);
  const preRef = useRef<HTMLPreElement>(null);
  // Follow new output only while the user is looking at the bottom of the log.
  const stickToBottomRef = useRef(true);

  const hiddenCount = showAll ? 0 : Math.max(0, lines.length - LOG_TAIL_LINES);
  const text = useMemo(
    () => (hiddenCount > 0 ? lines.slice(-LOG_TAIL_LINES) : lines).join('\n'),
    [lines, hiddenCount]
  );

  useEffect(() => {
    const el = preRef.current;
    if (el && stickToBottomRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [text]);

  const handleScroll = () => {
    const el = preRef.current;
    if (!el) return;
    stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
  };

  const handleDownload = () => {
    const blob = new Blob([lines.join('\n') + '\n'], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = downloadFileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  return (
    <div className="mt-6">
      <div className="flex flex-wrap justify-between items-center gap-2 mb-2">
        <h3 className="text-xl font-semibold text-slate-700 dark:text-slate-200">
          Script Execution Log
          <span className="ml-2 text-xs font-normal text-slate-500 dark:text-slate-400">{lines.length} lines</span>
        </h3>
        <div className="flex gap-2">
          {lines.length > LOG_TAIL_LINES && (
            <button type="button" onClick={() => setShowAll(v => !v)} className={buttonClass}>
              {showAll ? `Show last ${LOG_TAIL_LINES} lines` : `Show all ${lines.length} lines`}
            </button>
          )}
          <button type="button" onClick={handleDownload} disabled={lines.length === 0} className={buttonClass}>
            Download log
          </button>
        </div>
      </div>
      {hiddenCount > 0 && (
        <p className="mb-1 text-xs text-slate-500 dark:text-slate-400">
          {hiddenCount} earlier lines hidden. Use &quot;Show all&quot; or download the full log.
        </p>
      )}
      <pre
        ref={preRef}
        onScroll={handleScroll}
        data-testid="script-log"
        className="p-3 max-h-[500px] min-h-[120px] overflow-auto whitespace-pre-wrap break-words font-mono text-xs leading-relaxed rounded-lg bg-slate-900 text-slate-200 border border-slate-700 shadow-inner"
      >
        {lines.length > 0 ? text : (isRunning ? 'Waiting for script output...' : 'No output.')}
      </pre>
    </div>
  );
};

export default ScriptLogViewer;

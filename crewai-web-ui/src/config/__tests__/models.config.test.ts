import { codexModels, getAllModels, getModelConfig, localServerConfigs } from '../models.config';

// Mock global fetch
global.fetch = jest.fn();

describe('getAllModels', () => {
    beforeEach(() => {
        (global.fetch as jest.Mock).mockClear();
        // Reset localServerConfigs if we were modifying it, but here we just read it.
        // If we wanted to test adding servers, we might need to modify the exported array,
        // but for now we test with the default one and maybe mock different responses.
    });

    it('should fetch models from all configured sources', async () => {
        // Mock Ollama response
        (global.fetch as jest.Mock).mockImplementation((url: string) => {
            if (url.includes('11434')) {
                return Promise.resolve({
                    ok: true,
                    json: () => Promise.resolve({
                        models: [{ name: 'llama2' }]
                    })
                });
            }
            if (url.includes('8000')) {
                return Promise.resolve({
                    ok: true,
                    json: () => Promise.resolve({
                        data: [{ id: 'gpt-4-local' }]
                    })
                });
            }
            return Promise.reject(new Error('Unknown URL'));
        });

        const models = await getAllModels();

        // Check static models (we just check one existence)
        expect(models).toEqual(expect.arrayContaining([
            expect.objectContaining({ id: 'z-ai_glm-5.2' })
        ]));

        // Check Ollama
        expect(models).toEqual(expect.arrayContaining([
            expect.objectContaining({ id: 'llama2', name: '(Ollama) llama2' })
        ]));

        // Check Local
        expect(models).toEqual(expect.arrayContaining([
            expect.objectContaining({ id: 'local_gpt-4-local', name: '(Local) gpt-4-local' })
        ]));

        // Check every curated ChatGPT Codex model is offered, without a network listing call
        for (const { model } of codexModels) {
            expect(models).toEqual(expect.arrayContaining([
                expect.objectContaining({ id: `openai_${model}`, apiType: 'codex-responses' })
            ]));
        }
        expect((global.fetch as jest.Mock).mock.calls.some(([url]) => String(url).includes('chatgpt.com'))).toBe(false);
    });

    it('should handle local server failure gracefully', async () => {
        // Mock Ollama success, Local failure
        (global.fetch as jest.Mock).mockImplementation((url: string) => {
            if (url.includes('11434')) {
                return Promise.resolve({
                    ok: true,
                    json: () => Promise.resolve({
                        models: [{ name: 'llama2' }]
                    })
                });
            }
            if (url.includes('8000')) {
                return Promise.reject(new Error('Connection refused'));
            }
            return Promise.reject(new Error('Unknown URL'));
        });

        const models = await getAllModels();

        // Should still have static and Ollama
        expect(models).toEqual(expect.arrayContaining([
            expect.objectContaining({ id: 'z-ai_glm-5.2' })
        ]));
        expect(models).toEqual(expect.arrayContaining([
            expect.objectContaining({ id: 'llama2' })
        ]));

        // Should NOT have local
        const localModel = models.find(m => m.id.includes('local_'));
        expect(localModel).toBeUndefined();
    });

    it('should handle extra configured servers', async () => {
        // Temporarily add a server
        localServerConfigs.push({
            id: 'vllm',
            name: 'vLLM',
            baseURL: 'http://localhost:8000/v1'
        });

        (global.fetch as jest.Mock).mockImplementation((url: string) => {
            if (url.includes('11434')) return Promise.resolve({ ok: false }); // Ollama fail
            if (url.includes('8001')) return Promise.resolve({ ok: false }); // Local fail
            if (url.includes('8000')) {
                return Promise.resolve({
                    ok: true,
                    json: () => Promise.resolve({
                        data: [{ id: 'opt-125m' }]
                    })
                });
            }
            return Promise.reject(new Error('Unknown URL'));
        });

        const models = await getAllModels();

        expect(models).toEqual(expect.arrayContaining([
            expect.objectContaining({ id: 'vllm_opt-125m', name: '(vLLM) opt-125m' })
        ]));

        // Cleanup
        localServerConfigs.pop();
    });
});

describe('getModelConfig', () => {
    beforeEach(() => {
        (global.fetch as jest.Mock).mockClear();
    });

    it('should resolve static model config without network', async () => {
        const config = await getModelConfig('z-ai_glm-5.2');
        expect(config).toBeDefined();
        expect(config?.baseURL).toBe('https://integrate.api.nvidia.com/v1');
        expect(config?.model).toBe('z-ai/glm-5.2');
        expect(global.fetch).not.toHaveBeenCalled();
    });

    it('should resolve local server model config from prefix', async () => {
        const config = await getModelConfig('local_gpt-4-local');
        expect(config).toBeDefined();
        expect(config?.baseURL).toBe('http://localhost:8000/v1');
        expect(config?.model).toBe('gpt-4-local');
        expect(config?.name).toContain('(Local)');
        expect(global.fetch).not.toHaveBeenCalled();
    });

    it('should resolve ml-studio model config from prefix', async () => {
        const config = await getModelConfig('ml-studio_llama3');
        expect(config).toBeDefined();
        expect(config?.baseURL).toBe('http://localhost:1234/v1');
        expect(config?.model).toBe('llama3');
        expect(config?.name).toContain('(ML Studio)');
        expect(global.fetch).not.toHaveBeenCalled();
    });

    it('should resolve ChatGPT Codex model config from openai_ prefix', async () => {
        const config = await getModelConfig('openai_gpt-6.1-sol');
        expect(config).toMatchObject({
            model: 'gpt-6.1-sol',
            name: 'OpenAI - GPT-6.1 Sol (ChatGPT)',
            baseURL: 'https://chatgpt.com/backend-api/codex',
            apiType: 'codex-responses',
            accountIdEnv: 'OPENAI_CHATGPT_ACCOUNT_ID',
        });
        expect(global.fetch).not.toHaveBeenCalled();
    });

    it('should fallback to Ollama config for unknown IDs', async () => {
        const config = await getModelConfig('llama3');
        expect(config).toBeDefined();
        expect(config?.baseURL).toBe('http://localhost:11434/v1');
        expect(config?.model).toBe('llama3');
        expect(config?.name).toContain('(Ollama)');
        expect(global.fetch).not.toHaveBeenCalled();
    });
});

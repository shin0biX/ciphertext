import { describe, expect, it } from 'vitest';
import {
  applyAiAction,
  getAiEditRanges,
  loadAiSettings,
  revertAiAction,
  saveAiSettings,
  scrubStoredAiSecrets,
} from './ai';
import { decryptPadPayload, derivePadSecrets, encryptPadPayload, generateSalt } from './crypto';
import type { AiNoteAction, NoteTab, PadPayload } from './types';

describe('AI note action helpers', () => {
  const initialTabs: NoteTab[] = [
    { id: 't1', title: 'Architecture', content: '# Overview\nDraft notes.', updatedAt: 1 },
    { id: 't2', title: 'Tasks', content: '- [ ] First task', updatedAt: 2 },
  ];

  it('highlights separate changes and marks the location of deleted text', () => {
    const before = 'Move Monday to the calendar.\nKeep this line.\nSet red as the color.\nRemove this line.';
    const after = 'Move Friday to the calendar.\nKeep this line.\nSet blue as the color.\n';
    const ranges = getAiEditRanges(before, after);
    expect(ranges.map(({ start, end }) => after.slice(start, end))).toEqual(['Friday', 'blue', '']);
    expect(ranges.at(-1)).toEqual({ start: after.length, end: after.length });
  });

  it('highlights the occurrence changed by a targeted edit', () => {
    const before = 'Ship next week. Ship next week.';
    const action: AiNoteAction = {
      id: 'edit',
      type: 'update_note',
      mode: 'replace_text',
      findText: 'next week',
      replaceText: 'Friday',
      summary: 'Update delivery date',
      status: 'pending',
    };
    const res = applyAiAction([{ ...initialTabs[0], content: before }], 't1', action);
    expect(getAiEditRanges(before, res.tabs[0].content, res.action)).toEqual([{ start: 5, end: 11 }]);
  });

  it('replaces, appends, and reverts note edits cleanly', () => {
    const appendAction: AiNoteAction = {
      id: 'a1',
      type: 'update_note',
      mode: 'append',
      content: '## Next steps\n- Ship AI panel',
      summary: 'Append next steps',
      status: 'pending',
    };

    const applied = applyAiAction(initialTabs, 't1', appendAction);
    expect(applied.error).toBeUndefined();
    expect(applied.tabs[0].content).toBe('# Overview\nDraft notes.\n\n## Next steps\n- Ship AI panel');
    expect(applied.action.status).toBe('applied');

    const reverted = revertAiAction(applied.tabs, applied.activeTabId, applied.action);
    expect(reverted.tabs[0].content).toBe('# Overview\nDraft notes.');
    expect(reverted.action.status).toBe('reverted');
  });

  it('performs surgical replace_text and reports an error when snippet is missing', () => {
    const goodPatch: AiNoteAction = {
      id: 'a2',
      type: 'update_note',
      tabId: 't2',
      mode: 'replace_text',
      findText: 'First task',
      replaceText: 'Updated task',
      summary: 'Rename task',
      status: 'pending',
    };
    const res = applyAiAction(initialTabs, 't1', goodPatch);
    expect(res.tabs[1].content).toBe('- [ ] Updated task');
    expect(res.activeTabId).toBe('t2');

    const missingPatch: AiNoteAction = {
      ...goodPatch,
      id: 'a3',
      findText: 'Non-existent text',
    };
    const failed = applyAiAction(initialTabs, 't1', missingPatch);
    expect(failed.error).toBeTruthy();
    expect(failed.tabs).toEqual(initialTabs);

    const latexPatch: AiNoteAction = {
      id: 'a3b',
      type: 'update_note',
      tabId: 't1',
      mode: 'replace_text',
      findText: 'Draft notes.',
      replaceText: '$$x^2 + y^2 = $&$$',
      summary: 'Insert LaTeX with dollar signs',
      status: 'pending',
    };
    const latexRes = applyAiAction(initialTabs, 't1', latexPatch);
    expect(latexRes.tabs[0].content).toBe('# Overview\n$$x^2 + y^2 = $&$$');

    const deletedUndo = revertAiAction(
      initialTabs.filter((t) => t.id !== 't1'),
      't2',
      latexRes.action
    );
    expect(deletedUndo.error).toBeTruthy();
    expect(deletedUndo.action.status).toBe('applied');
  });

  it('creates a new note tab and removes it on undo', () => {
    const createAction: AiNoteAction = {
      id: 'a4',
      type: 'create_note',
      title: 'Flowchart',
      content: '```mermaid\nflowchart TD\n  A --> B\n```',
      summary: 'Create Flowchart note',
      status: 'pending',
    };

    const created = applyAiAction(initialTabs, 't2', createAction);
    expect(created.tabs).toHaveLength(3);
    expect(created.tabs[0].title).toBe('Flowchart');
    expect(created.activeTabId).toBe(created.tabs[0].id);

    const undone = revertAiAction(created.tabs, created.activeTabId, created.action);
    expect(undone.tabs).toHaveLength(2);
    expect(undone.activeTabId).toBe('t2');
    expect(undone.action.status).toBe('reverted');
  });

  it('refuses to undo an AI edit after the note was changed manually', () => {
    const action: AiNoteAction = {
      id: 'guard-1',
      type: 'update_note',
      mode: 'append',
      content: 'AI addition',
      summary: 'Append AI text',
      status: 'pending',
    };
    const applied = applyAiAction(initialTabs, 't1', action);
    expect(applied.error).toBeUndefined();
    const editedTabs = applied.tabs.map((tab, i) =>
      i === 0 ? { ...tab, content: `${tab.content}\n\nManual addition` } : tab
    );
    const blocked = revertAiAction(editedTabs, 't1', applied.action);
    expect(blocked.error).toBeTruthy();
    expect(blocked.action.status).toBe('applied');
    expect(blocked.tabs[0].content).toContain('Manual addition');
  });

  it('refuses to undo creating a note after the created note was edited', () => {
    const action: AiNoteAction = {
      id: 'guard-2',
      type: 'create_note',
      title: 'New note',
      content: 'Original',
      summary: 'Create note',
      status: 'pending',
    };
    const created = applyAiAction(initialTabs, 't1', action);
    const editedTabs = created.tabs.map((tab, i) =>
      i === 0 ? { ...tab, content: 'Edited by user' } : tab
    );
    const blocked = revertAiAction(editedTabs, created.activeTabId, created.action);
    expect(blocked.error).toBeTruthy();
    expect(blocked.tabs).toHaveLength(3);
    expect(blocked.action.status).toBe('applied');
  });

  it('rejects AI note actions that would exceed workspace limits', () => {
    const action: AiNoteAction = {
      id: 'too-long',
      type: 'create_note',
      title: 'Big',
      content: 'a'.repeat(1_000_001),
      summary: 'Huge note',
      status: 'pending',
    };
    const result = applyAiAction(initialTabs, 't1', action);
    expect(result.error).toContain('too large');
    expect(result.tabs).toEqual(initialTabs);
  });

  it('never persists AI API keys or access passwords to localStorage', () => {
    window.localStorage.clear();
    saveAiSettings({
      provider: 'openai',
      apiKey: 'sk-secret-key',
      accessPassword: 'secret-access',
      model: 'gpt-test',
      baseUrl: '',
      autoApply: true,
      contextScope: 'active',
      reasoningEffort: 'auto',
    });
    const stored = window.localStorage.getItem('cipherpad:ai-settings') ?? '';
    expect(stored).toContain('gpt-test');
    expect(stored).not.toContain('sk-secret-key');
    expect(stored).not.toContain('secret-access');
    const loaded = loadAiSettings();
    expect(loaded.apiKey).toBe('');
    expect(loaded.accessPassword).toBe('');
    expect(loaded.model).toBe('gpt-test');
    window.localStorage.clear();
  });

  it('scrubs legacy plaintext secrets from stored AI settings on startup', () => {
    window.localStorage.clear();
    window.localStorage.setItem(
      'cipherpad:ai-settings',
      JSON.stringify({
        provider: 'openai',
        apiKey: 'sk-old-plaintext',
        accessPassword: 'old-access-password',
        model: 'gpt-kept',
        baseUrl: '',
        autoApply: false,
        contextScope: 'active',
        reasoningEffort: 'auto',
      })
    );
    scrubStoredAiSecrets();
    const stored = window.localStorage.getItem('cipherpad:ai-settings') ?? '';
    expect(stored).toContain('gpt-kept');
    expect(stored).not.toContain('sk-old-plaintext');
    expect(stored).not.toContain('old-access-password');
    window.localStorage.clear();
  });

  it('encrypts and decrypts chat history with and without model labels', async () => {
    const salt = generateSalt();
    const secrets = await derivePadSecrets('strong-passphrase', salt, 10_000);
    const payload: PadPayload = {
      version: 1,
      activeTabId: 't1',
      tabs: initialTabs,
      aiChat: [
        { id: 'old', role: 'assistant', content: 'An older reply', createdAt: 99 },
        { id: 'm1', role: 'user', content: 'Explain AES-GCM briefly', createdAt: 100 },
        {
          id: 'm2',
          role: 'assistant',
          content: 'AES-GCM provides authenticated encryption.',
          createdAt: 101,
          model: 'subq-savant-1.4-free',
          actions: [
            {
              id: 'act-1',
              type: 'create_note',
              title: 'AES Notes',
              content: 'AES-GCM summary',
              summary: 'Create AES note',
              status: 'applied',
              createdTabId: 't9',
            },
          ],
        },
      ],
    };

    const { iv, ciphertext } = await encryptPadPayload(payload, secrets.encKey, 'ai-vault');
    const decrypted = await decryptPadPayload(ciphertext, iv, secrets.encKey, 'ai-vault');
    expect(decrypted).toEqual(payload);
  });
});

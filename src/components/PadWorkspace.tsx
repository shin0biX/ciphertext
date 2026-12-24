import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bot,
  Check,
  Columns2,
  Copy,
  Download,
  Edit3,
  Eye,
  KeyRound,
  Keyboard,
  Loader2,
  Lock,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  PanelLeft,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Settings,
  Share2,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
  WifiOff,
  X,
} from 'lucide-react';
import {
  applyAiAction,
  authorizeOpenCodeAccess,
  fetchAiModels,
  fetchAiStatus,
  getAiEditRanges,
  loadAiSettings,
  revertAiAction,
  saveAiSettings,
  sendAiChat,
  type AiEditRange,
  type AiModelOption,
  type AiServerStatus,
  type AiSettings,
} from '../lib/ai';
import { ApiError, createPad, deletePad, updatePad } from '../lib/api';
import { parseWorkspaceBackup } from '../lib/backup';
import {
  derivePadSecrets,
  encryptPadPayload,
  generateSalt,
  isValidAiAction,
  isValidAiModelId,
  MAX_AI_ACTIONS,
  MAX_AI_CHAT_MESSAGES,
  MAX_AI_MESSAGE_CHARS,
  MAX_AI_REQUEST_CHARS,
  MAX_TABS,
  validatePadPayloadForSave,
} from '../lib/crypto';
import { buildNotesZip } from '../lib/exportNotes';
import { normalizeFolder } from '../lib/folders';
import {
  applyHighlight,
  formatNotePreview,
  formatObsidianNote,
  insertBlockTemplate,
  looksLikeObsidianOrMarkdown,
  toggleLinePrefix,
  wrapSelection,
  type EditResult,
} from '../lib/formatter';
import { HIGHLIGHT_COLORS, type HighlightColor } from '../lib/highlightColors';
import {   clearDraft, saveDraft } from '../lib/draft';
import { clearAiEditHighlights, highlightAiEditInPreview, highlightMatches } from '../lib/highlight';
import {
  isMarkdownFile,
  MAX_MARKDOWN_FILES,
  MAX_MARKDOWN_FILE_BYTES,
  noteTitleFromFilename,
} from '../lib/importFiles';
import { extractPdfText, isPdfFile, MAX_PDF_FILE_BYTES, PdfImportError } from '../lib/pdfImport';
import { recordRecentWorkspace } from '../lib/recent';
import { clamp, startPointerDrag } from '../lib/resize';
import { restoreTabFromTrash, type TrashEntry } from '../lib/trash';
import type {
  AiChatMessage,
  AiContextScope,
  AiNoteAction,
  EditorMode,
  NoteTab,
  PadPayload,
  ThemeMode,
} from '../lib/types';
import { AiChatPanel } from './AiChatPanel';
import { AiConfigForm } from './AiConfigForm';
import { CommandPalette, type PaletteCommand } from './CommandPalette';
import { FindInNoteBar } from './FindInNoteBar';
import { Modal } from './Modal';
import { PasswordInput } from './PasswordInput';
import { ResizeHandle } from './ResizeHandle';
import { SelectionToolbar } from './SelectionToolbar';
import { ShareNoteModal } from './ShareNoteModal';
import { Sidebar } from './Sidebar';
import { ThemeToggle } from './ThemeToggle';
import { WorkspacePrint } from './WorkspacePrint';

export interface SessionSecrets {
  salt: string;
  encKey: CryptoKey;
  verifier: string;
}

type WritingFont = 'sans' | 'serif' | 'mono';

export interface ShortcutConfig {
  toggleSidebar: string;
  searchNotes: string;
  newNote: string;
}

export const DEFAULT_SHORTCUTS: ShortcutConfig = {
  toggleSidebar: 'Mod+\\',
  searchNotes: 'Mod+Shift+F',
  newNote: 'Alt+N',
};

export function loadShortcuts(): ShortcutConfig {
  try {
    const raw = window.localStorage.getItem('cipherpad:shortcuts');
    if (!raw) return DEFAULT_SHORTCUTS;
    const parsed = JSON.parse(raw) as Partial<ShortcutConfig>;
    // Legacy value: Mod+B was removed because it conflicts with editor bold.
    const savedToggle = parsed.toggleSidebar === 'Mod+B' ? '' : parsed.toggleSidebar;
    return {
      toggleSidebar: savedToggle || DEFAULT_SHORTCUTS.toggleSidebar,
      searchNotes: parsed.searchNotes || DEFAULT_SHORTCUTS.searchNotes,
      newNote: parsed.newNote || DEFAULT_SHORTCUTS.newNote,
    };
  } catch {
    return DEFAULT_SHORTCUTS;
  }
}

interface WorkspacePrefs {
  writingFont: WritingFont;
  fontSize: number;
  fullWidth: boolean;
  autoSave: boolean;
  autoFormatPaste: boolean;
  sidebarWidth: number;
  aiWidth: number;
  writeWidth: number;
  readWidth: number;
  splitRatio: number;
}

const DEFAULT_PREFS: WorkspacePrefs = {
  writingFont: 'sans',
  fontSize: 16,
  fullWidth: false,
  autoSave: true,
  autoFormatPaste: true,
  sidebarWidth: 252,
  aiWidth: 380,
  writeWidth: 760,
  readWidth: 760,
  splitRatio: 0.5,
};

function loadPrefs(): WorkspacePrefs {
  try {
    const raw = window.localStorage.getItem('cipherpad:prefs');
    if (!raw) return DEFAULT_PREFS;
    const p = JSON.parse(raw) as Partial<WorkspacePrefs>;
    const font =
      p.writingFont === 'serif' || p.writingFont === 'mono' || p.writingFont === 'sans'
        ? p.writingFont
        : DEFAULT_PREFS.writingFont;
    return {
      writingFont: font,
      fontSize:
        typeof p.fontSize === 'number' && p.fontSize >= 14 && p.fontSize <= 20
          ? Math.round(p.fontSize)
          : DEFAULT_PREFS.fontSize,
      fullWidth: typeof p.fullWidth === 'boolean' ? p.fullWidth : DEFAULT_PREFS.fullWidth,
      autoSave: typeof p.autoSave === 'boolean' ? p.autoSave : DEFAULT_PREFS.autoSave,
      autoFormatPaste:
        typeof p.autoFormatPaste === 'boolean' ? p.autoFormatPaste : DEFAULT_PREFS.autoFormatPaste,
      sidebarWidth:
        typeof p.sidebarWidth === 'number' && Number.isFinite(p.sidebarWidth)
          ? clamp(Math.round(p.sidebarWidth), 180, 480)
          : DEFAULT_PREFS.sidebarWidth,
      aiWidth:
        typeof p.aiWidth === 'number' && Number.isFinite(p.aiWidth)
          ? clamp(Math.round(p.aiWidth), 280, 760)
          : DEFAULT_PREFS.aiWidth,
      writeWidth:
        typeof p.writeWidth === 'number' && Number.isFinite(p.writeWidth)
          ? clamp(Math.round(p.writeWidth), 440, 1400)
          : DEFAULT_PREFS.writeWidth,
      readWidth:
        typeof p.readWidth === 'number' && Number.isFinite(p.readWidth)
          ? clamp(Math.round(p.readWidth), 440, 1400)
          : DEFAULT_PREFS.readWidth,
      splitRatio:
        typeof p.splitRatio === 'number' && Number.isFinite(p.splitRatio)
          ? clamp(p.splitRatio, 0.2, 0.8)
          : DEFAULT_PREFS.splitRatio,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

function matchesShortcut(e: KeyboardEvent, combo: string): boolean {
  const parts = combo.split('+').map((p) => p.trim().toLowerCase());
  const keyPart = parts[parts.length - 1];
  const needsMod = parts.includes('mod');
  const needsShift = parts.includes('shift');
  const needsAlt = parts.includes('alt');
  const hasMod = e.metaKey || e.ctrlKey;

  if (needsMod !== hasMod) return false;
  if (needsShift !== e.shiftKey) return false;
  if (needsAlt !== e.altKey) return false;
  return e.key.toLowerCase() === keyPart;
}

interface PadWorkspaceProps {
  slug: string;
  isNew: boolean;
  initialPayload: PadPayload;
  initialVersion: number | null;
  initialUpdatedAt: number | null;
  initialDirty: boolean;
  sessionSecrets: SessionSecrets | null;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onBackHome: () => void;
  onLock: () => void;
  onReloadFromServer: () => Promise<'reloaded' | 'locked' | 'not_found'>;
  onSavedNewPad: (secrets: SessionSecrets, version: number, updatedAt: number) => void;
  onUpdatedPad: (version: number, updatedAt: number, newSecrets?: SessionSecrets) => void;
  onDeletedPad: () => void;
}

function createTabId(): string {
  return (
    globalThis.crypto.randomUUID?.() ??
    `tab-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  );
}

function downloadFile(filename: string, content: string | Blob, mimeType: string) {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function PadWorkspace({
  slug,
  isNew,
  initialPayload,
  initialVersion,
  initialUpdatedAt,
  initialDirty,
  sessionSecrets,
  theme,
  onToggleTheme,
  onBackHome,
  onLock,
  onReloadFromServer,
  onSavedNewPad,
  onUpdatedPad,
  onDeletedPad,
}: PadWorkspaceProps) {
  const [tabs, setTabs] = useState<NoteTab[]>(initialPayload.tabs);
  const [activeTabId, setActiveTabId] = useState<string>(initialPayload.activeTabId);
  const [dirty, setDirty] = useState(initialDirty);
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [reloadedNotice, setReloadedNotice] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(initialUpdatedAt);
  const [version, setVersion] = useState<number | null>(initialVersion);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  // Shell & editor preferences
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(() => loadPrefs().sidebarWidth);
  const [aiWidth, setAiWidth] = useState(() => loadPrefs().aiWidth);
  const [writeWidth, setWriteWidth] = useState(() => loadPrefs().writeWidth);
  const [readWidth, setReadWidth] = useState(() => loadPrefs().readWidth);
  const [splitRatio, setSplitRatio] = useState(() => loadPrefs().splitRatio);
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 768px)').matches : true
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [mode, setMode] = useState<EditorMode>('edit');
  const [writingFont, setWritingFont] = useState<WritingFont>(() => loadPrefs().writingFont);
  const [fontSize, setFontSize] = useState<number>(() => loadPrefs().fontSize);
  const [fullWidth, setFullWidth] = useState(() => loadPrefs().fullWidth);
  const [autoSave, setAutoSave] = useState(() => loadPrefs().autoSave);
  const [autoFormatPaste, setAutoFormatPaste] = useState(() => loadPrefs().autoFormatPaste);
  const [shortcuts, setShortcuts] = useState<ShortcutConfig>(loadShortcuts);

  // Contextual UI state
  const [hasSelection, setHasSelection] = useState(false);
  const [previewSelection, setPreviewSelection] = useState('');
  const [showFormatToolbar, setShowFormatToolbar] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [findHighlight, setFindHighlight] = useState<{ query: string; index: number } | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [formatNotice, setFormatNotice] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [deletedUndo, setDeletedUndo] = useState<{
    tab: NoteTab;
    index: number;
    prevActiveId: string;
  } | null>(null);
  const [trash, setTrash] = useState<TrashEntry[]>([]);
  const [trashOpen, setTrashOpen] = useState(false);
  const [shareTabId, setShareTabId] = useState<string | null>(null);

  // AI assistant state (chat history persists encrypted in PadPayload)
  const [aiOpen, setAiOpen] = useState(false);
  const [aiMessages, setAiMessages] = useState<AiChatMessage[]>(initialPayload.aiChat ?? []);
  const [aiSending, setAiSending] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiSelection, setAiSelection] = useState('');
  const [aiEditHighlight, setAiEditHighlight] = useState<{
    tab: NoteTab;
    beforeText: string;
    text: string;
    ranges: AiEditRange[];
  } | null>(null);
  const [aiSettings, setAiSettings] = useState<AiSettings>(loadAiSettings);
  const [aiServerStatus, setAiServerStatus] = useState<AiServerStatus | null>(null);
  const [aiModels, setAiModels] = useState<AiModelOption[]>([]);
  const [aiFetchingModels, setAiFetchingModels] = useState(false);
  const [aiModelsError, setAiModelsError] = useState<string | null>(null);
  const aiSessionIdRef = useRef<string>(`cipherpad-${createTabId()}`);
  const aiAbortRef = useRef<AbortController | null>(null);
  const aiModelsAbortRef = useRef<AbortController | null>(null);
  const aiInputRef = useRef<HTMLTextAreaElement>(null);
  const tabsRef = useRef(tabs);
  const activeTabIdRef = useRef(activeTabId);
  const aiMessagesRef = useRef(aiMessages);
  tabsRef.current = tabs;
  activeTabIdRef.current = activeTabId;
  aiMessagesRef.current = aiMessages;

  // Modals & Menus
  const [menuOpen, setMenuOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<'editor' | 'ai' | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  const [setPasswordOpen, setSetPasswordOpen] = useState(false);
  const [newPadPassword, setNewPadPassword] = useState('');
  const [newPadConfirm, setNewPadConfirm] = useState('');
  const [setPasswordError, setSetPasswordError] = useState<string | null>(null);

  const [changePwOpen, setChangePwOpen] = useState(false);
  const [nextPassword, setNextPassword] = useState('');
  const [nextPasswordConfirm, setNextPasswordConfirm] = useState('');
  const [changePwError, setChangePwError] = useState<string | null>(null);
  const [changingPw, setChangingPw] = useState(false);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [importConfirm, setImportConfirm] = useState<PadPayload | null>(null);
  const [conflictOpen, setConflictOpen] = useState(false);
  const [conflictCurrentVersion, setConflictCurrentVersion] = useState<number | null>(null);
  const [reloadConfirmOpen, setReloadConfirmOpen] = useState(false);

  const editorRef = useRef<HTMLTextAreaElement>(null);
  const aiEditHighlightRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const noteImportInputRef = useRef<HTMLInputElement>(null);
  const previewContainerRef = useRef<HTMLDivElement>(null);
  const splitContainerRef = useRef<HTMLDivElement>(null);
  const writeColumnRef = useRef<HTMLDivElement>(null);
  const readColumnRef = useRef<HTMLDivElement>(null);
  const proseRef = useRef<HTMLDivElement>(null);
  const scrolledAiEditRef = useRef<typeof aiEditHighlight>(null);
  const savingRef = useRef(false);
  const timeoutsRef = useRef<Set<number>>(new Set());

  const scheduleTimeout = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timeoutsRef.current.delete(id);
      fn();
    }, ms);
    timeoutsRef.current.add(id);
    return id;
  }, []);

  // Clear pending timers and any in-flight AI request on unmount.
  useEffect(() => {
    const timers = timeoutsRef.current;
    return () => {
      timers.forEach((id) => window.clearTimeout(id));
      timers.clear();
      aiAbortRef.current?.abort();
      aiModelsAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void fetchAiStatus()
      .then((status) => {
        if (!cancelled) setAiServerStatus(status);
      })
      .catch(() => {
        // Ignore status check failures when offline.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    saveAiSettings(aiSettings);
  }, [aiSettings]);

  // Record opt-in recent workspace when unlocked
  useEffect(() => {
    if (sessionSecrets) {
      recordRecentWorkspace(slug);
    }
  }, [sessionSecrets, slug]);

  // Persist editor and layout preferences across sessions
  useEffect(() => {
    try {
      window.localStorage.setItem(
        'cipherpad:prefs',
        JSON.stringify({
          writingFont,
          fontSize,
          fullWidth,
          autoSave,
          autoFormatPaste,
          sidebarWidth,
          aiWidth,
          writeWidth,
          readWidth,
          splitRatio,
        })
      );
    } catch {
      // ignore storage errors
    }
  }, [writingFont, fontSize, fullWidth, autoSave, autoFormatPaste, sidebarWidth, aiWidth, writeWidth, readWidth, splitRatio]);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const onChange = () => setIsDesktop(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Network online/offline listeners
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Sync incoming payload only when loaded/unlocked/reloaded
  useEffect(() => {
    setTabs(initialPayload.tabs);
    setActiveTabId(initialPayload.activeTabId);
    setAiMessages(initialPayload.aiChat ?? []);
    setAiError(null);
    setAiEditHighlight(null);
    setVersion(initialVersion);
    setLastUpdatedAt(initialUpdatedAt);
    setDirty(initialDirty);
    setSaveError(null);
    setTrash([]);
    setTrashOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPayload]);

  // Close overflow menu on outside click / Escape
  useEffect(() => {
    if (!menuOpen) return;
    const handleClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('mousedown', handleClick);
    window.addEventListener('keydown', handleKey);
    window.requestAnimationFrame(() => {
      menuRef.current?.querySelector<HTMLButtonElement>('button[role="menuitem"]')?.focus();
    });
    return () => {
      window.removeEventListener('mousedown', handleClick);
      window.removeEventListener('keydown', handleKey);
    };
  }, [menuOpen]);

  const handleMenuKeyDown = (e: React.KeyboardEvent) => {
    const menu = menuRef.current?.querySelector<HTMLElement>('[role="menu"]');
    if (!menu) return;
    const buttons = Array.from(menu.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]:not(:disabled)'));
    if (buttons.length === 0) return;
    const idx = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      buttons[(idx + 1) % buttons.length].focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      buttons[(idx - 1 + buttons.length) % buttons.length].focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      buttons[0].focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      buttons[buttons.length - 1].focus();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setMenuOpen(false);
    }
  };

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? tabs[0],
    [tabs, activeTabId]
  );

  // Debounce preview rendering so typing in split mode does not re-parse on every keypress.
  const [previewContent, setPreviewContent] = useState({
    tabId: activeTab?.id,
    content: activeTab?.content ?? '',
  });
  const [workspacePrintTabs, setWorkspacePrintTabs] = useState<NoteTab[] | null>(null);
  useEffect(() => {
    if (mode === 'edit') return;
    const delay = (activeTab?.content.length ?? 0) > 20_000 ? 300 : 150;
    const timer = window.setTimeout(() => setPreviewContent({
      tabId: activeTab?.id,
      content: activeTab?.content ?? '',
    }), delay);
    return () => window.clearTimeout(timer);
  }, [activeTab?.id, activeTab?.content, mode]);

  // Load the markdown renderer (marked, DOMPurify, KaTeX) only when preview is needed.
  const [renderer, setRenderer] = useState<typeof import('../lib/markdown').prepareMarkdownPreview | null>(null);
  useEffect(() => {
    if (mode === 'edit' || renderer) return;
    let cancelled = false;
    void import('../lib/markdown').then((mod) => {
      if (!cancelled) setRenderer(() => mod.prepareMarkdownPreview);
    });
    return () => {
      cancelled = true;
    };
  }, [mode, renderer]);

  const previewSource = previewContent.tabId === activeTab?.id
    ? previewContent.content
    : activeTab?.content ?? '';
  const previewVisible = mode !== 'edit';
  const preview = useMemo(
    () => previewVisible && renderer ? renderer(previewSource, { theme, print: false }) : null,
    [previewVisible, renderer, previewSource, theme]
  );
  const [diagramPreview, setDiagramPreview] = useState<{ preview: typeof preview; html: string } | null>(null);
  useEffect(() => {
    if (!preview?.renderDiagrams) return;
    let cancelled = false;
    void preview.renderDiagrams().then((html) => {
      if (!cancelled) setDiagramPreview({ preview, html });
    });
    return () => {
      cancelled = true;
    };
  }, [preview]);

  const renderedMarkdown = diagramPreview?.preview === preview ? diagramPreview.html : preview?.html ?? '';

  // Highlight AI edits and find-in-note matches in the Read preview after each render.
  const visibleAiEdit = aiEditHighlight?.tab === activeTab ? aiEditHighlight : null;
  useEffect(() => {
    const container = previewContainerRef.current;
    if (!container) return;
    highlightMatches(container, '', 0);
    const prose = proseRef.current;
    if (prose) clearAiEditHighlights(prose);

    if (prose && visibleAiEdit && renderer && (mode === 'preview' || mode === 'split')) {
      const beforeHtml = visibleAiEdit.beforeText
        ? renderer(visibleAiEdit.beforeText, { theme, print: false }).html
        : '';
      const firstChange = highlightAiEditInPreview(prose, beforeHtml);
      if (firstChange && scrolledAiEditRef.current !== visibleAiEdit) {
        scrolledAiEditRef.current = visibleAiEdit;
        firstChange.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
      }
    }

    if (findHighlight?.query) {
      highlightMatches(container, findHighlight.query, findHighlight.index);
    }
  }, [renderedMarkdown, visibleAiEdit, findHighlight, mode, theme, renderer]);

  const stats = useMemo(() => {
    const text = activeTab?.content ?? '';
    const chars = text.length;
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    return { chars, words };
  }, [activeTab?.content]);

  const buildPayload = useCallback(
    (): PadPayload => ({
      version: 1,
      activeTabId: activeTab?.id ?? tabs[0].id,
      tabs,
      ...(aiMessages.length > 0 ? { aiChat: aiMessages } : {}),
    }),
    [activeTab?.id, aiMessages, tabs]
  );

  const showTempNotice = useCallback(
    (msg: string) => {
      setFormatNotice(msg);
      scheduleTimeout(() => {
        setFormatNotice((curr) => (curr === msg ? null : curr));
      }, 2400);
    },
    [scheduleTimeout]
  );

  const importNoteFiles = async (files: File[]) => {
    const batch = files.slice(0, MAX_MARKDOWN_FILES);
    let added = 0;
    let skipped = files.length - batch.length;
    let firstError: string | null = null;
    let truncatedNotice = false;
    const newTabs: NoteTab[] = [];
    const noteError = (message: string) => {
      firstError ??= message;
    };
    if (batch.some(isPdfFile)) {
      showTempNotice('Reading PDF…');
    }
    for (const file of batch) {
      if (isPdfFile(file)) {
        if (file.size > MAX_PDF_FILE_BYTES) {
          skipped++;
          noteError('PDF is too large (20 MB max)');
          continue;
        }
        try {
          const buffer = await file.arrayBuffer();
          const result = await extractPdfText(buffer);
          if (!result.content.trim()) {
            skipped++;
            noteError('No selectable text found in that PDF');
            continue;
          }
          newTabs.push({
            id: createTabId(),
            title: noteTitleFromFilename(file.name),
            content: result.content,
            updatedAt: Date.now(),
          });
          added++;
          if (result.truncated) truncatedNotice = true;
        } catch (err) {
          skipped++;
          noteError(err instanceof PdfImportError ? err.message : 'Could not read that PDF');
        }
        continue;
      }
      if (!isMarkdownFile(file) || file.size > MAX_MARKDOWN_FILE_BYTES) {
        skipped++;
        continue;
      }
      try {
        const content = await file.text();
        newTabs.push({
          id: createTabId(),
          title: noteTitleFromFilename(file.name),
          content,
          updatedAt: Date.now(),
        });
        added++;
      } catch {
        skipped++;
      }
    }

    // Keep the workspace within the saved-payload note limit.
    let notesToAdd = newTabs;
    if (tabs.length + newTabs.length > MAX_TABS) {
      const room = Math.max(0, MAX_TABS - tabs.length);
      notesToAdd = newTabs.slice(0, room);
      skipped += newTabs.length - room;
      if (notesToAdd.length > 0) noteError(`note limit is ${MAX_TABS}`);
    }
    added = notesToAdd.length;

    if (notesToAdd.length > 0) {
      setTabs((prev) => [...notesToAdd, ...prev]);
      setActiveTabId(notesToAdd[0].id);
      setDirty(true);
    }
    if (added > 0 && skipped === 0 && !truncatedNotice) {
      showTempNotice(added === 1 ? `Added "${notesToAdd[0].title}"` : `Added ${added} notes`);
    } else if (added > 0) {
      const detail = firstError
        ? firstError
        : truncatedNotice
          ? 'PDF text was truncated'
          : `${skipped} skipped`;
      showTempNotice(`Added ${added} ${added === 1 ? 'note' : 'notes'} (${detail})`);
    } else if (skipped > 0) {
      showTempNotice(firstError ?? 'No Markdown or PDF files imported');
    }
  };

  const handleDropFiles = (e: React.DragEvent) => {
    const files = Array.from(e.dataTransfer?.files ?? []);
    setDragActive(false);
    if (files.length === 0) return;
    e.preventDefault();
    void importNoteFiles(files);
  };

  const handleDragOverFiles = (e: React.DragEvent) => {
    if (!Array.from(e.dataTransfer?.types ?? []).includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (!dragActive) setDragActive(true);
  };

  const handleDragLeaveFiles = (e: React.DragEvent) => {
    const related = e.relatedTarget as Node | null;
    if (!related || !e.currentTarget.contains(related)) setDragActive(false);
  };

  const performSave = useCallback(
    async (overrideExpectedVersion?: number) => {
      if (!sessionSecrets) {
        setSetPasswordError(null);
        setSetPasswordOpen(true);
        return;
      }
      // Prevent overlapping saves from racing on the same expectedVersion.
      if (savingRef.current) return;
      // When offline, keep the draft dirty; auto-save retries once the connection returns.
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;

      savingRef.current = true;
      setSaving(true);
      setSaveError(null);
      try {
        const payload = buildPayload();
        const validationError = validatePadPayloadForSave(payload);
        if (validationError) {
          setSaveError(validationError);
          return;
        }
        const { iv, ciphertext } = await encryptPadPayload(payload, sessionSecrets.encKey, slug);
        const res = await updatePad(slug, {
          salt: sessionSecrets.salt,
          iv,
          ciphertext,
          verifier: sessionSecrets.verifier,
          expectedVersion: overrideExpectedVersion ?? version ?? undefined,
        });
        setVersion(res.version);
        setLastUpdatedAt(res.updatedAt);
        const latestPayload: PadPayload = {
          version: 1,
          activeTabId: activeTabIdRef.current,
          tabs: tabsRef.current,
          ...(aiMessagesRef.current.length > 0 ? { aiChat: aiMessagesRef.current } : {}),
        };
        if (JSON.stringify(latestPayload) === JSON.stringify(payload)) {
          setDirty(false);
          void clearDraft(slug);
        }
        setJustSaved(true);
        scheduleTimeout(() => setJustSaved(false), 1800);
        onUpdatedPad(res.version, res.updatedAt);
      } catch (err) {
        if (err instanceof ApiError && err.code === 'VERSION_CONFLICT') {
          setConflictCurrentVersion(err.currentVersion ?? null);
          setConflictOpen(true);
        } else {
          setSaveError(err instanceof Error ? err.message : 'Failed to save encrypted workspace.');
        }
      } finally {
        savingRef.current = false;
        setSaving(false);
      }
    },
    [buildPayload, onUpdatedPad, scheduleTimeout, sessionSecrets, slug, version]
  );

  const saveCurrentDraft = useCallback(async () => {
    if (!sessionSecrets) return;
    try {
      const payload = buildPayload();
      if (validatePadPayloadForSave(payload)) return;
      const { iv, ciphertext } = await encryptPadPayload(payload, sessionSecrets.encKey, slug);
      await saveDraft({ slug, salt: sessionSecrets.salt, iv, ciphertext, updatedAt: Date.now() });
    } catch {
      // Ignore draft storage failures; the in-memory draft is still intact.
    }
  }, [buildPayload, sessionSecrets, slug]);

  // Keep an encrypted draft in IndexedDB whenever edits are unsaved, so closing
  // the tab before the auto-save debounce does not lose work.
  useEffect(() => {
    if (!sessionSecrets || !dirty) return;
    const timer = window.setTimeout(() => {
      void saveCurrentDraft();
    }, 500);
    return () => window.clearTimeout(timer);
  }, [dirty, saveCurrentDraft, sessionSecrets]);

  // Best-effort flush when the tab is hidden or closed before the debounce fires.
  useEffect(() => {
    if (!sessionSecrets || !dirty) return;
    const flush = () => {
      void saveCurrentDraft();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [dirty, saveCurrentDraft, sessionSecrets]);

  const lockNow = useCallback(async () => {
    if (dirty && sessionSecrets) {
      await saveCurrentDraft();
    }
    onLock();
  }, [dirty, onLock, saveCurrentDraft, sessionSecrets]);

  const lockNowRef = useRef(lockNow);
  lockNowRef.current = lockNow;

  // Lock the workspace after 10 minutes without activity.
  useEffect(() => {
    if (!sessionSecrets) return;
    const idleMs = 10 * 60 * 1000;
    let timer = window.setTimeout(() => void lockNowRef.current(), idleMs);
    const reset = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void lockNowRef.current(), idleMs);
    };
    const events = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll'] as const;
    events.forEach((ev) => window.addEventListener(ev, reset, { passive: true }));
    return () => {
      window.clearTimeout(timer);
      events.forEach((ev) => window.removeEventListener(ev, reset));
    };
  }, [sessionSecrets]);

  const performReload = useCallback(async () => {
    setReloading(true);
    setSaveError(null);
    try {
      const outcome = await onReloadFromServer();
      if (outcome === 'reloaded') {
        setDirty(false);
        setReloadedNotice(true);
        scheduleTimeout(() => setReloadedNotice(false), 2200);
      } else if (outcome === 'not_found' && !sessionSecrets) {
        setSaveError('No saved workspace exists at this URL on the server yet.');
      }
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to reload from server.');
    } finally {
      setReloading(false);
    }
  }, [onReloadFromServer, scheduleTimeout, sessionSecrets]);

  const handleReloadClick = useCallback(() => {
    if (dirty) {
      setReloadConfirmOpen(true);
      return;
    }
    void performReload();
  }, [dirty, performReload]);

  const handleAddTab = useCallback((folder?: string) => {
    if (tabs.length >= MAX_TABS) {
      showTempNotice(`Note limit is ${MAX_TABS}`);
      return;
    }
    const nextIndex = tabs.length + 1;
    const normalized = normalizeFolder(folder);
    const newTab: NoteTab = {
      id: createTabId(),
      title: `Untitled ${nextIndex}`,
      content: '',
      updatedAt: Date.now(),
      ...(normalized ? { folder: normalized } : {}),
    };
    setTabs((prev) => [newTab, ...prev]);
    setActiveTabId(newTab.id);
    setDirty(true);
    window.requestAnimationFrame(() => editorRef.current?.focus());
  }, [showTempNotice, tabs.length]);

  const handleMoveTabToFolder = useCallback((tabId: string, folder: string) => {
    const normalized = normalizeFolder(folder);
    const now = Date.now();
    setTabs((prev) =>
      prev.map((t) => {
        if (t.id !== tabId) return t;
        if (normalized) return { ...t, folder: normalized, updatedAt: now };
        const { folder: _drop, ...rest } = t;
        return { ...rest, updatedAt: now };
      })
    );
    setDirty(true);
  }, []);

  const handleRenameTab = useCallback((tabId: string, newTitle: string) => {
    const now = Date.now();
    setTabs((prev) =>
      prev.map((t) => (t.id === tabId ? { ...t, title: newTitle, updatedAt: now } : t))
    );
    setDirty(true);
  }, []);

  const handleDuplicateTab = useCallback(
    (tabId: string) => {
      const source = tabs.find((t) => t.id === tabId);
      if (!source) return;
      if (tabs.length >= MAX_TABS) {
        showTempNotice(`Note limit is ${MAX_TABS}`);
        return;
      }
      const dup: NoteTab = {
        id: createTabId(),
        title: `${source.title} (Copy)`,
        content: source.content,
        updatedAt: Date.now(),
        ...(source.folder ? { folder: source.folder } : {}),
      };
      const idx = tabs.findIndex((t) => t.id === tabId);
      setTabs((prev) => [...prev.slice(0, idx + 1), dup, ...prev.slice(idx + 1)]);
      setActiveTabId(dup.id);
      setDirty(true);
    },
    [showTempNotice, tabs]
  );

  const exportNoteTab = useCallback(
    (tab: NoteTab) => {
      const safeTitle =
        tab.title
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9-_]+/g, '-')
          .replace(/^-+|-+$/g, '') || 'note';
      downloadFile(`${slug}-${safeTitle}.md`, tab.content, 'text/markdown');
    },
    [slug]
  );

  const handleExportTab = useCallback(
    (tabId: string) => {
      const tab = tabs.find((t) => t.id === tabId);
      if (tab) exportNoteTab(tab);
    },
    [exportNoteTab, tabs]
  );

  const handleExportAllNotes = useCallback(() => {
    downloadFile(`${slug}-notes.zip`, new Blob([buildNotesZip(tabs) as BlobPart], { type: 'application/zip' }), 'application/zip');
    showTempNotice(`Exported ${tabs.length} ${tabs.length === 1 ? 'note' : 'notes'} as .zip`);
  }, [showTempNotice, slug, tabs]);

  const handleShareTab = useCallback((tabId: string) => {
    setShareTabId(tabId);
  }, []);

  const handleReorderTab = useCallback((sourceId: string, targetId: string) => {
    setTabs((prev) => {
      const from = prev.findIndex((t) => t.id === sourceId);
      const to = prev.findIndex((t) => t.id === targetId);
      if (from === -1 || to === -1 || from === to) return prev;
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
    setDirty(true);
  }, []);

  const handleDeleteTab = useCallback(
    (tabId: string) => {
      const idx = tabs.findIndex((t) => t.id === tabId);
      if (idx === -1) return;
      const target = tabs[idx];

      const now = Date.now();

      if (tabs.length === 1) {
        const meaningful = Boolean(target.content.trim() || target.title !== 'Untitled');
        const resetTab: NoteTab = {
          id: createTabId(),
          title: 'Untitled',
          content: '',
          updatedAt: now,
        };
        setTabs([resetTab]);
        setActiveTabId(resetTab.id);
        setDirty(true);
        if (meaningful) {
          setTrash((prev) => [
            ...prev,
            { tab: target, index: 0, deletedAt: now, replacedTabId: resetTab.id },
          ]);
          setDeletedUndo({ tab: target, index: 0, prevActiveId: target.id });
        }
        return;
      }

      const prevActiveId = activeTabId;
      const nextTabs = tabs.filter((t) => t.id !== tabId);
      setTabs(nextTabs);
      if (activeTabId === tabId) {
        const fallback = nextTabs[Math.max(0, idx - 1)] ?? nextTabs[0];
        setActiveTabId(fallback.id);
      }
      setDirty(true);
      setTrash((prev) => [...prev, { tab: target, index: idx, deletedAt: now }]);
      setDeletedUndo({ tab: target, index: idx, prevActiveId });
    },
    [activeTabId, tabs]
  );

  // Auto-dismiss undo toast after 6 seconds
  useEffect(() => {
    if (!deletedUndo) return;
    const timer = window.setTimeout(() => setDeletedUndo(null), 6000);
    return () => window.clearTimeout(timer);
  }, [deletedUndo]);

  const restoreNoticeShown = useRef(false);
  useEffect(() => {
    if (initialDirty && !restoreNoticeShown.current) {
      restoreNoticeShown.current = true;
      showTempNotice('Restored unsaved draft');
    }
  }, [initialDirty, showTempNotice]);

  const restoreFromTrash = useCallback(
    (tabId: string) => {
      const entry = trash.find((item) => item.tab.id === tabId);
      if (!entry) return;
      setTrash((prev) => prev.filter((item) => item.tab.id !== tabId));
      setTabs((current) => restoreTabFromTrash(current, entry));
      setActiveTabId(entry.tab.id);
      setDirty(true);
      setDeletedUndo((curr) => (curr && curr.tab.id === tabId ? null : curr));
    },
    [trash]
  );

  const handleUndoDelete = () => {
    if (!deletedUndo) return;
    if (trash.some((item) => item.tab.id === deletedUndo.tab.id)) {
      restoreFromTrash(deletedUndo.tab.id);
    } else {
      setDeletedUndo(null);
    }
  };

  const updateAiActionState = useCallback(
    (messageId: string, actionId: string, updater: (action: AiNoteAction) => AiNoteAction) => {
      setAiMessages((prev) =>
        prev.map((m) =>
          m.id !== messageId || !m.actions
            ? m
            : { ...m, actions: m.actions.map((a) => (a.id === actionId ? updater(a) : a)) }
        )
      );
    },
    []
  );

  const showAiEdit = useCallback((before: NoteTab | undefined, after: NoteTab | undefined, action?: AiNoteAction) => {
    if (!after || before?.content === after.content) return;
    const beforeText = before?.content.replace(/\r\n?/g, '\n') ?? '';
    const text = after.content.replace(/\r\n?/g, '\n');
    const ranges = getAiEditRanges(beforeText, text, action);
    if (!ranges.length) return;
    setAiEditHighlight({ tab: after, beforeText, text, ranges });
    setPreviewContent({ tabId: after.id, content: after.content });
    setMode((current) => (current === 'split' ? 'split' : 'preview'));
    if (window.matchMedia('(max-width: 767px)').matches) setAiOpen(false);
  }, []);

  useLayoutEffect(() => {
    const editor = editorRef.current;
    const highlight = aiEditHighlightRef.current;
    const firstChange = highlight?.querySelector('mark');
    if (!visibleAiEdit || !editor || !highlight || !firstChange) return;
    const changeTop = firstChange.getBoundingClientRect().top - highlight.getBoundingClientRect().top;
    editor.scrollTop = highlight.scrollTop + changeTop - editor.clientHeight / 3;
    highlight.scrollTop = editor.scrollTop;
  }, [visibleAiEdit, mode]);

  const handleApplyAiAction = useCallback(
    (messageId: string, actionId: string) => {
      const msg = aiMessages.find((m) => m.id === messageId);
      const targetAction = msg?.actions?.find((a) => a.id === actionId);
      if (!targetAction) return;

      const res = applyAiAction(tabs, activeTab.id, targetAction);
      if (res.error) {
        setAiError(res.error);
        return;
      }
      setAiError(null);
      setTabs(res.tabs);
      setActiveTabId(res.activeTabId);
      if (res.action.type !== 'rename_note') {
        showAiEdit(tabs.find((tab) => tab.id === res.activeTabId), res.tabs.find((tab) => tab.id === res.activeTabId), res.action);
      }
      updateAiActionState(messageId, actionId, () => res.action);
      setDirty(true);
      showTempNotice(res.action.summary);
    },
    [activeTab.id, aiMessages, showAiEdit, showTempNotice, tabs, updateAiActionState]
  );

  const handleRevertAiAction = useCallback(
    (messageId: string, actionId: string) => {
      const msg = aiMessages.find((m) => m.id === messageId);
      const targetAction = msg?.actions?.find((a) => a.id === actionId);
      if (!targetAction) return;

      const res = revertAiAction(tabs, activeTab.id, targetAction);
      if (res.error) {
        setAiError(res.error);
        return;
      }
      setAiError(null);
      setTabs(res.tabs);
      setActiveTabId(res.activeTabId);
      const revertedTab = res.tabs.find((tab) => tab.id === res.activeTabId);
      if (revertedTab) {
        setPreviewContent({ tabId: revertedTab.id, content: revertedTab.content });
      }
      setAiEditHighlight(null);
      updateAiActionState(messageId, actionId, () => res.action);
      setDirty(true);
      showTempNotice('Reverted AI edit');
    },
    [activeTab.id, aiMessages, showTempNotice, tabs, updateAiActionState]
  );

  const handleDismissAiAction = useCallback(
    (messageId: string, actionId: string) => {
      updateAiActionState(messageId, actionId, (a) => ({ ...a, status: 'dismissed' }));
      setDirty(true);
    },
    [updateAiActionState]
  );

  const handleSendAiPrompt = useCallback(
    async (prompt: string) => {
      const trimmed = prompt.trim();
      if (!trimmed || aiSending) return;
      if (trimmed.length > MAX_AI_REQUEST_CHARS) {
        setAiError(
          `Message is too long (max ${MAX_AI_REQUEST_CHARS.toLocaleString('en-US')} characters).`
        );
        return;
      }

      const userMsg: AiChatMessage = {
        id: createTabId(),
        role: 'user',
        content: trimmed,
        createdAt: Date.now(),
      };

      const historySnapshot = [...aiMessages, userMsg].slice(-30);
      setAiMessages((prev) => [...prev, userMsg].slice(-MAX_AI_CHAT_MESSAGES));
      setAiError(null);
      setAiSending(true);
      setDirty(true);

      const controller = new AbortController();
      aiAbortRef.current = controller;
      const attachedSelection = aiSelection;
      if (attachedSelection) setAiSelection('');

      try {
        const result = await sendAiChat({
          messages: historySnapshot,
          scope: aiSettings.contextScope,
          activeTabId: activeTab.id,
          tabs,
          selection: attachedSelection,
          settings: aiSettings,
          sessionId: aiSessionIdRef.current,
          signal: controller.signal,
        });

        const rawActions = Array.isArray(result.actions) ? result.actions : [];
        let finalActions = rawActions
          .filter(isValidAiAction)
          .slice(0, MAX_AI_ACTIONS) as AiNoteAction[];
        const rawReply = typeof result.reply === 'string' ? result.reply : '';
        const safeReply =
          rawReply.length > MAX_AI_MESSAGE_CHARS
            ? `${rawReply.slice(0, MAX_AI_MESSAGE_CHARS - 24)}\n\n…(reply shortened)`
            : rawReply;
        if (aiSettings.autoApply && finalActions.length > 0) {
          const originalTabs = tabsRef.current;
          let nextTabs = originalTabs;
          let nextActiveId = activeTabIdRef.current;
          const processed: AiNoteAction[] = [];
          for (const action of finalActions) {
            const res = applyAiAction(nextTabs, nextActiveId, action);
            if (!res.error) {
              nextTabs = res.tabs;
              nextActiveId = res.activeTabId;
              processed.push(res.action);
            } else {
              processed.push(action);
            }
          }
          setTabs(nextTabs);
          setActiveTabId(nextActiveId);
          showAiEdit(
            originalTabs.find((tab) => tab.id === nextActiveId),
            nextTabs.find((tab) => tab.id === nextActiveId),
            processed.length === 1 ? processed[0] : undefined,
          );
          finalActions = processed;
        }

        const assistantMsg: AiChatMessage = {
          id: createTabId(),
          role: 'assistant',
          content: safeReply,
          createdAt: Date.now(),
          ...(isValidAiModelId(result.model) ? { model: result.model } : {}),
          ...(finalActions.length > 0 ? { actions: finalActions } : {}),
        };

        setAiMessages((prev) => [...prev, assistantMsg].slice(-MAX_AI_CHAT_MESSAGES));
        setDirty(true);
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        if (
          err instanceof ApiError &&
          (err.code === 'OPENCODE_PASSWORD_REQUIRED' || err.code === 'OPENCODE_PASSWORD_INVALID')
        ) {
          setAiSettings((prev) => ({ ...prev, accessPassword: '' }));
        }
        setAiError(err instanceof Error ? err.message : 'Failed to get AI response.');
      } finally {
        if (aiAbortRef.current === controller) {
          aiAbortRef.current = null;
        }
        setAiSending(false);
      }
    },
    [activeTab.id, aiMessages, aiSelection, aiSending, aiSettings, showAiEdit, tabs]
  );

  const handleAskAiWithSelection = useCallback(() => {
    const el = editorRef.current;
    const selected =
      el && el.selectionEnd > el.selectionStart
        ? el.value.slice(el.selectionStart, el.selectionEnd)
        : '';
    if (selected) setAiSelection(selected);
    setAiOpen(true);
    window.requestAnimationFrame(() => aiInputRef.current?.focus());
  }, []);

  const handleClearAiChat = useCallback(() => {
    setAiMessages([]);
    setAiError(null);
    setDirty(true);
  }, []);

  const updateAiScope = useCallback((scope: AiContextScope) => {
    setAiSettings((prev) => ({ ...prev, contextScope: scope }));
  }, []);

  const updateAiSettings = useCallback((updater: (prev: AiSettings) => AiSettings) => {
    setAiModelsError(null);
    setAiSettings((prev) => {
      const next = updater(prev);
      if (next.provider !== prev.provider || next.baseUrl !== prev.baseUrl) {
        setAiModels([]);
      }
      if (next.provider !== prev.provider || next.model !== prev.model || next.baseUrl !== prev.baseUrl
          || (next.provider === 'auto' && next.apiKey !== prev.apiKey)) {
        return { ...next, reasoningEffort: 'auto' };
      }
      return next;
    });
  }, []);

  const handleFetchAiModels = useCallback(async () => {
    aiModelsAbortRef.current?.abort();
    const controller = new AbortController();
    aiModelsAbortRef.current = controller;
    setAiFetchingModels(true);
    setAiModelsError(null);
    try {
      const res = await fetchAiModels(aiSettings, controller.signal);
      setAiModels(res.models);
      if (res.models.length === 0) {
        setAiModelsError('Provider returned an empty model list.');
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      if (
        err instanceof ApiError &&
        (err.code === 'OPENCODE_PASSWORD_REQUIRED' || err.code === 'OPENCODE_PASSWORD_INVALID')
      ) {
        setAiSettings((prev) => ({ ...prev, accessPassword: '' }));
      }
      setAiModelsError(err instanceof Error ? err.message : 'Failed to fetch models.');
    } finally {
      if (aiModelsAbortRef.current === controller) {
        aiModelsAbortRef.current = null;
      }
      setAiFetchingModels(false);
    }
  }, [aiSettings]);

  const selectedServerProvider =
    aiSettings.provider === 'auto' ? aiServerStatus?.defaultProvider : aiSettings.provider;
  const serverPasswordGated = Boolean(
    aiServerStatus?.serverAccessPasswordRequired ?? aiServerStatus?.opencodePasswordRequired
  );
  const usesServerKey = Boolean(
    !aiSettings.apiKey.trim() &&
      selectedServerProvider &&
      aiServerStatus?.availableServerProviders?.includes(selectedServerProvider)
  );
  const opencodeLocked = usesServerKey && serverPasswordGated && !aiSettings.accessPassword.trim();
  const opencodeUnlocked =
    usesServerKey && serverPasswordGated && Boolean(aiSettings.accessPassword.trim());

  const handleUnlockOpenCode = useCallback(async (password: string) => {
    await authorizeOpenCodeAccess(password);
    setAiSettings((prev) => ({
      ...prev,
      provider: 'auto',
      apiKey: '',
      baseUrl: '',
      accessPassword: password,
    }));
    setAiError(null);
    setAiModelsError(null);
  }, []);

  const handleLockOpenCode = useCallback(() => {
    setAiSettings((prev) => ({
      ...prev,
      accessPassword: '',
      ...(prev.apiKey.trim() ? {} : { provider: 'auto', model: '', baseUrl: '' }),
    }));
    setAiModels([]);
  }, []);

  // Global & configurable keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        setAiOpen((v) => !v);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void performSave();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'l' && sessionSecrets) {
        e.preventDefault();
        void lockNow();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === '/') {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
        return;
      }
      if (
        (e.metaKey || e.ctrlKey) &&
        !e.shiftKey &&
        e.key.toLowerCase() === 'f' &&
        (document.activeElement === editorRef.current || findOpen)
      ) {
        e.preventDefault();
        setFindOpen(true);
        return;
      }
      if (matchesShortcut(e, shortcuts.toggleSidebar)) {
        e.preventDefault();
        if (window.innerWidth < 768) {
          setMobileSidebarOpen((v) => !v);
        } else {
          setSidebarOpen((v) => !v);
        }
        return;
      }
      if (matchesShortcut(e, shortcuts.searchNotes)) {
        e.preventDefault();
        if (window.innerWidth < 768) {
          setMobileSidebarOpen(true);
        } else {
          setSidebarOpen(true);
        }
        window.requestAnimationFrame(() => searchInputRef.current?.focus());
        return;
      }
      if (matchesShortcut(e, shortcuts.newNote)) {
        e.preventDefault();
        handleAddTab();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [findOpen, handleAddTab, lockNow, performSave, sessionSecrets, shortcuts]);

  // Debounced auto-save when unlocked
  useEffect(() => {
    if (
      !autoSave ||
      !dirty ||
      !sessionSecrets ||
      isNew ||
      !isOnline ||
      saving ||
      reloading ||
      conflictOpen ||
      reloadConfirmOpen ||
      changePwOpen ||
      deleteOpen
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      void performSave();
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [
    autoSave,
    dirty,
    sessionSecrets,
    isNew,
    isOnline,
    saving,
    reloading,
    conflictOpen,
    reloadConfirmOpen,
    changePwOpen,
    deleteOpen,
    performSave,
  ]);

  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  // Pane resize handlers
  const startSidebarResize = (e: React.PointerEvent) => {
    const startW = sidebarWidth;
    startPointerDrag(e, {
      axis: 'x',
      onDelta: (delta) => setSidebarWidth(clamp(Math.round(startW + delta), 180, 480)),
    });
  };

  const startAiResize = (e: React.PointerEvent) => {
    const startW = aiWidth;
    startPointerDrag(e, {
      axis: 'x',
      onDelta: (delta) => setAiWidth(clamp(Math.round(startW - delta), 280, 760)),
    });
  };

  const startSplitResize = (e: React.PointerEvent) => {
    const container = splitContainerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const axis = isDesktop ? 'x' : 'y';
    const total = axis === 'x' ? rect.width : rect.height;
    if (total <= 0) return;
    const startRatio = splitRatio;
    startPointerDrag(e, {
      axis,
      onDelta: (delta) => setSplitRatio(clamp(startRatio + delta / total, 0.2, 0.8)),
    });
  };

  const renderColumnResizeHandles = (
    columnRef: React.RefObject<HTMLDivElement | null>,
    width: number,
    setWidth: React.Dispatch<React.SetStateAction<number>>,
    label: string,
  ) => {
    const startEdgeResize = (edge: -1 | 1) => (e: React.PointerEvent) => {
      const startW = columnRef.current?.getBoundingClientRect().width ?? width;
      startPointerDrag(e, {
        axis: 'x',
        onDelta: (delta) => {
          setFullWidth(false);
          setWidth(clamp(Math.round(startW + edge * delta * 2), 440, 1400));
        },
      });
    };
    const stepColumn = (delta: number) => {
      setFullWidth(false);
      setWidth((w) => clamp(w + delta, 440, 1400));
    };
    const resetColumn = () => {
      setFullWidth(false);
      setWidth(DEFAULT_PREFS.writeWidth);
    };

    return (
      <>
        <ResizeHandle
          orientation="vertical"
          label={`Resize ${label} width`}
          value={width}
          min={440}
          max={1400}
          step={24}
          onStartDrag={startEdgeResize(-1)}
          onStep={(d) => stepColumn(-d)}
          onReset={resetColumn}
          className="hidden md:flex absolute inset-y-4 -left-2 z-10 w-3 cursor-col-resize items-center justify-center"
          lineClassName="h-12 w-0.5 rounded-full bg-transparent transition-colors group-hover:bg-[var(--accent)]/45 group-focus-visible:bg-[var(--accent)]/60"
        />
        <ResizeHandle
          orientation="vertical"
          label={`Resize ${label} width`}
          value={width}
          min={440}
          max={1400}
          step={24}
          onStartDrag={startEdgeResize(1)}
          onStep={stepColumn}
          onReset={resetColumn}
          className="hidden md:flex absolute inset-y-4 -right-2 z-10 w-3 cursor-col-resize items-center justify-center"
          lineClassName="h-12 w-0.5 rounded-full bg-transparent transition-colors group-hover:bg-[var(--accent)]/45 group-focus-visible:bg-[var(--accent)]/60"
        />
      </>
    );
  };

  const handleContentChange = (nextContent: string) => {
    const now = Date.now();
    setTabs((prev) =>
      prev.map((t) => (t.id === activeTab.id ? { ...t, content: nextContent, updatedAt: now } : t))
    );
    setDirty(true);
  };

  const applyEditResult = useCallback(
    (result: EditResult) => {
      const now = Date.now();
      setTabs((prev) =>
        prev.map((t) => (t.id === activeTab.id ? { ...t, content: result.text, updatedAt: now } : t))
      );
      setDirty(true);
      window.requestAnimationFrame(() => {
        const el = editorRef.current;
        if (!el) return;
        el.focus();
        el.setSelectionRange(result.selectionStart, result.selectionEnd);
        setHasSelection(result.selectionStart !== result.selectionEnd);
      });
    },
    [activeTab.id]
  );

  const runWrap = useCallback(
    (before: string, after = before, placeholder = 'text') => {
      const el = editorRef.current;
      const start = el?.selectionStart ?? activeTab.content.length;
      const end = el?.selectionEnd ?? activeTab.content.length;
      applyEditResult(wrapSelection(activeTab.content, start, end, before, after, placeholder));
    },
    [activeTab.content, applyEditResult]
  );

  const runHighlight = useCallback(
    (color: HighlightColor) => {
      const el = editorRef.current;
      const start = el?.selectionStart ?? activeTab.content.length;
      const end = el?.selectionEnd ?? activeTab.content.length;
      applyEditResult(applyHighlight(activeTab.content, start, end, color));
    },
    [activeTab.content, applyEditResult]
  );

  const runLinePrefix = useCallback(
    (prefix: string) => {
      const el = editorRef.current;
      const start = el?.selectionStart ?? activeTab.content.length;
      const end = el?.selectionEnd ?? activeTab.content.length;
      applyEditResult(toggleLinePrefix(activeTab.content, start, end, prefix));
    },
    [activeTab.content, applyEditResult]
  );

  const runInsertBlock = useCallback(
    (template: string, cursorOffset?: number) => {
      const el = editorRef.current;
      const start = el?.selectionStart ?? activeTab.content.length;
      const end = el?.selectionEnd ?? activeTab.content.length;
      applyEditResult(insertBlockTemplate(activeTab.content, start, end, template, cursorOffset));
    },
    [activeTab.content, applyEditResult]
  );

  const handleFormatCurrentNote = useCallback(() => {
    const formatted = formatObsidianNote(activeTab.content);
    if (formatted !== activeTab.content) {
      handleContentChange(formatted);
      showTempNotice('Note formatted');
    } else {
      showTempNotice('Already formatted');
    }
    if (mode === 'edit' && window.innerWidth >= 768 && formatted.trim()) {
      setMode('split');
    }
  }, [activeTab.content, mode, showTempNotice]);

  const handleEditorPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const pastedFiles = Array.from(e.clipboardData?.files ?? []).filter(isMarkdownFile);
    if (pastedFiles.length > 0) {
      e.preventDefault();
      void importNoteFiles(pastedFiles);
      return;
    }
    if (!autoFormatPaste) return;
    const pasted = e.clipboardData.getData('text/plain');
    if (!pasted || !looksLikeObsidianOrMarkdown(pasted)) return;

    e.preventDefault();
    const formattedPaste = formatObsidianNote(pasted);
    const el = e.currentTarget;
    const start = el.selectionStart ?? activeTab.content.length;
    const end = el.selectionEnd ?? activeTab.content.length;
    const nextText = activeTab.content.slice(0, start) + formattedPaste + activeTab.content.slice(end);
    const caret = start + formattedPaste.length;

    applyEditResult({
      text: nextText,
      selectionStart: caret,
      selectionEnd: caret,
    });

    if (mode === 'edit' && window.innerWidth >= 768) {
      setMode('split');
    }
    showTempNotice('Formatted Obsidian note');
  };

  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!(e.metaKey || e.ctrlKey)) return;
    const key = e.key.toLowerCase();
    if (key === 'b') {
      e.preventDefault();
      runWrap('**', '**', 'bold');
    } else if (key === 'i') {
      e.preventDefault();
      runWrap('*', '*', 'italic');
    } else if (key === 'k') {
      return; // Let global Cmd+K open Command Palette
    } else if (e.shiftKey && key === 'h') {
      e.preventDefault();
      runHighlight('yellow');
    }
  };

  const updateSelectionState = () => {
    const el = editorRef.current;
    if (!el) return;
    setHasSelection(el.selectionStart !== el.selectionEnd);
  };

  // Track text selected in the rendered Read preview so it can be highlighted in place.
  useEffect(() => {
    if (mode === 'edit') {
      setPreviewSelection('');
      return;
    }
    const updatePreviewSelection = () => {
      const container = previewContainerRef.current;
      const selection = window.getSelection();
      if (!container || !selection || selection.isCollapsed || selection.rangeCount === 0) {
        setPreviewSelection('');
        return;
      }
      const range = selection.getRangeAt(0);
      if (!container.contains(range.commonAncestorContainer)) {
        setPreviewSelection('');
        return;
      }
      setPreviewSelection(selection.toString().trim());
    };
    document.addEventListener('selectionchange', updatePreviewSelection);
    return () => document.removeEventListener('selectionchange', updatePreviewSelection);
  }, [mode, activeTab.id]);

  const applyPreviewHighlight = useCallback(
    (color: HighlightColor) => {
      const selected = previewSelection.trim();
      if (!selected) return;
      const index = activeTab.content.indexOf(selected);
      if (index === -1) {
        showTempNotice('Could not match that selection to the note text. Highlight it in Write mode.');
        return;
      }
      const result = applyHighlight(activeTab.content, index, index + selected.length, color);
      const now = Date.now();
      setTabs((prev) =>
        prev.map((t) => (t.id === activeTab.id ? { ...t, content: result.text, updatedAt: now } : t))
      );
      setDirty(true);
      window.getSelection()?.removeAllRanges();
      setPreviewSelection('');
      showTempNotice(`Highlighted in ${color}`);
    },
    [activeTab.content, activeTab.id, previewSelection, showTempNotice]
  );

  const handlePreviewClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = (e.target as HTMLElement).closest('a[data-wikilink]') as HTMLAnchorElement | null;
    if (!target) return;
    e.preventDefault();
    const linkName = target.getAttribute('data-wikilink')?.trim();
    if (!linkName) return;

    const existing = tabs.find((t) => t.title.toLowerCase() === linkName.toLowerCase());
    if (existing) {
      setActiveTabId(existing.id);
      return;
    }
    const newTab: NoteTab = {
      id: createTabId(),
      title: linkName,
      content: `# ${linkName}\n\n`,
      updatedAt: Date.now(),
    };
    setTabs((prev) => [newTab, ...prev]);
    setActiveTabId(newTab.id);
    setDirty(true);
    showTempNotice(`Opened [[${linkName}]]`);
  };

  const handleCreateFirstEncryption = async (e: FormEvent) => {
    e.preventDefault();
    if (newPadPassword.length < 8) {
      setSetPasswordError('Use at least 8 characters.');
      return;
    }
    if (newPadPassword !== newPadConfirm) {
      setSetPasswordError('Passwords do not match.');
      return;
    }

    setSetPasswordError(null);
    setSaving(true);
    try {
      const salt = generateSalt();
      const secrets = await derivePadSecrets(newPadPassword, salt);
      const payload = buildPayload();
      const validationError = validatePadPayloadForSave(payload);
      if (validationError) {
        setSetPasswordError(validationError);
        return;
      }
      const { iv, ciphertext } = await encryptPadPayload(payload, secrets.encKey, slug);
      const res = await createPad(slug, {
        salt,
        iv,
        ciphertext,
        verifier: secrets.verifier,
      });

      setVersion(res.version);
      setLastUpdatedAt(res.updatedAt);
      setDirty(false);
      void clearDraft(slug);
      setSetPasswordOpen(false);
      setNewPadPassword('');
      setNewPadConfirm('');
      onSavedNewPad({ salt, ...secrets }, res.version, res.updatedAt);
    } catch (err) {
      setSetPasswordError(err instanceof Error ? err.message : 'Failed to save encrypted workspace.');
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!sessionSecrets) return;
    if (nextPassword.length < 8) {
      setChangePwError('Use at least 8 characters.');
      return;
    }
    if (nextPassword !== nextPasswordConfirm) {
      setChangePwError('Passwords do not match.');
      return;
    }

    setChangePwError(null);
    setChangingPw(true);
    try {
      const newSalt = generateSalt();
      const newSecrets = await derivePadSecrets(nextPassword, newSalt);
      const payload = buildPayload();
      const validationError = validatePadPayloadForSave(payload);
      if (validationError) {
        setChangePwError(validationError);
        return;
      }
      const { iv, ciphertext } = await encryptPadPayload(payload, newSecrets.encKey, slug);

      const res = await updatePad(slug, {
        salt: newSalt,
        iv,
        ciphertext,
        verifier: sessionSecrets.verifier,
        newVerifier: newSecrets.verifier,
        expectedVersion: version ?? undefined,
      });

      setVersion(res.version);
      setLastUpdatedAt(res.updatedAt);
      setDirty(false);
      void clearDraft(slug);
      setChangePwOpen(false);
      setNextPassword('');
      setNextPasswordConfirm('');
      onUpdatedPad(res.version, res.updatedAt, { salt: newSalt, ...newSecrets });
    } catch (err) {
      setChangePwError(err instanceof Error ? err.message : 'Unable to change password.');
    } finally {
      setChangingPw(false);
    }
  };

  const handleDeletePad = async () => {
    if (!sessionSecrets) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deletePad(slug, sessionSecrets.verifier);
      void clearDraft(slug);
      setDeleteOpen(false);
      onDeletedPad();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Failed to delete workspace.');
    } finally {
      setDeleting(false);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 2_000_000) {
      showTempNotice('Backup file is too large (2 MB max)');
      return;
    }
    let text: string;
    try {
      text = await file.text();
    } catch {
      showTempNotice('Could not read backup file');
      return;
    }
    const payload = parseWorkspaceBackup(text);
    if (!payload) {
      showTempNotice('Invalid backup file');
      return;
    }
    setImportConfirm(payload);
  };

  const handlePrint = useCallback(() => {
    if (!activeTab) return;
    setWorkspacePrintTabs([activeTab]);
  }, [activeTab]);

  const finishWorkspacePrint = useCallback((error?: string) => {
    setWorkspacePrintTabs(null);
    if (error) showTempNotice(error);
  }, [showTempNotice]);

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedUrl(true);
      scheduleTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const updateShortcut = (key: keyof ShortcutConfig, value: string) => {
    setShortcuts((prev) => {
      const next = { ...prev, [key]: value };
      try {
        window.localStorage.setItem('cipherpad:shortcuts', JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const paletteCommands: PaletteCommand[] = useMemo(
    () => [
      { id: 'new-note', label: 'New Note', shortcut: shortcuts.newNote, action: () => handleAddTab() },
      { id: 'export-zip', label: 'Export All Notes (.zip)', action: handleExportAllNotes },
      {
        id: 'import-notes',
        label: 'Import .md or .pdf Notes',
        action: () => noteImportInputRef.current?.click(),
      },
      { id: 'share-note', label: 'Share Current Note', action: () => setShareTabId(activeTab.id) },
      {
        id: 'save',
        label: sessionSecrets ? 'Save Workspace' : 'Encrypt & Save Workspace',
        shortcut: 'Cmd/Ctrl+S',
        action: () => void performSave(),
      },
      { id: 'reload', label: 'Reload From Server', action: handleReloadClick },
      {
        id: 'toggle-sidebar',
        label: sidebarOpen ? 'Hide Sidebar' : 'Show Sidebar',
        shortcut: shortcuts.toggleSidebar,
        action: () => setSidebarOpen((v) => !v),
      },
      {
        id: 'find',
        label: 'Find in Note',
        shortcut: 'Cmd/Ctrl+F',
        action: () => setFindOpen(true),
      },
      {
        id: 'format',
        label: 'Format Obsidian / Markdown Note',
        action: handleFormatCurrentNote,
      },
      { id: 'mode-edit', label: 'Switch to Write Mode', action: () => setMode('edit') },
      { id: 'mode-split', label: 'Switch to Split Mode', action: () => setMode('split') },
      { id: 'mode-read', label: 'Switch to Read Mode', action: () => setMode('preview') },
      {
        id: 'full-width',
        label: fullWidth ? 'Use Reading Width (760px)' : 'Use Full Editor Width',
        action: () => setFullWidth((w) => !w),
      },
      { id: 'theme', label: 'Toggle Light / Dark Theme', action: onToggleTheme },
      {
        id: 'toggle-ai',
        label: aiOpen ? 'Hide AI Assistant' : 'Open AI Assistant',
        shortcut: 'Cmd/Ctrl+J',
        action: () => setAiOpen((v) => !v),
      },
      { id: 'settings', label: 'Workspace Settings', action: () => setSettingsSection('editor') },
      {
        id: 'shortcuts',
        label: 'Keyboard Shortcuts',
        shortcut: 'Cmd/Ctrl+/',
        action: () => setShortcutsOpen(true),
      },
      ...(sessionSecrets
        ? [
            {
              id: 'lock',
              label: 'Lock Workspace',
              shortcut: 'Cmd/Ctrl+Shift+L',
              action: () => void lockNow(),
            },
          ]
        : []),
    ],
    [
      aiOpen,
      fullWidth,
      handleAddTab,
      handleFormatCurrentNote,
      handleReloadClick,
      lockNow,
      onToggleTheme,
      performSave,
      sessionSecrets,
      shortcuts,
      sidebarOpen,
    ]
  );

  const editorStyle = {
    fontSize: `${fontSize}px`,
    lineHeight: 1.7,
  };

  const editorFontFamilyClass =
    writingFont === 'serif'
      ? 'font-editorial'
      : writingFont === 'mono'
        ? 'font-mono'
        : 'font-sans';
  const proseClassName = `prose-cipher ${
    writingFont === 'serif' ? 'prose-serif' : writingFont === 'mono' ? 'prose-mono' : ''
  }`;

  return (
    <div
      className="flex h-full flex-col bg-[var(--bg)] text-[var(--fg)] print:block print:h-auto"
      onDragOver={handleDragOverFiles}
      onDragLeave={handleDragLeaveFiles}
      onDrop={handleDropFiles}
    >
      {workspacePrintTabs && (
        <WorkspacePrint
          tabs={workspacePrintTabs}
          proseClassName={proseClassName}
          proseStyle={editorStyle}
          onFinish={finishWorkspacePrint}
        />
      )}
      {/* Compact Native Top Toolbar (48px) */}
      <header className="h-12 shrink-0 border-b border-[var(--border)] bg-[var(--toolbar)] px-2 sm:px-3.5 pt-safe print:hidden">
        <div className="flex h-full items-center justify-between gap-1.5 sm:gap-2">
          {/* Left: Sidebar toggle + Wordmark + Workspace Slug + Sync Status */}
          <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => {
                if (window.innerWidth < 768) {
                  setMobileSidebarOpen((v) => !v);
                } else {
                  setSidebarOpen((v) => !v);
                }
              }}
              title={`Toggle sidebar (${shortcuts.toggleSidebar})`}
              aria-label="Toggle sidebar"
              className="cursor-pointer inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--fg-muted)] transition-colors duration-150 hover:bg-[var(--surface-hover)] hover:text-[var(--fg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              <PanelLeft className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onBackHome}
              title="Back to CipherPad home"
              className="cursor-pointer hidden items-center gap-1.5 rounded-md px-1.5 py-1 text-[13px] font-semibold tracking-tight text-[var(--fg)] transition-colors duration-150 hover:bg-[var(--surface-hover)] sm:inline-flex"
            >
              <ArrowLeft className="h-3.5 w-3.5 text-[var(--fg-muted)]" aria-hidden="true" />
              <span>CipherPad</span>
            </button>

            <span className="hidden h-3.5 w-px bg-[var(--border)] sm:inline-block" aria-hidden="true" />

            <span className="truncate font-mono text-[12.5px] font-medium text-[var(--fg)] max-w-[76px] sm:max-w-[200px]">
              /{slug}
            </span>

            {/* Sync / Save Status Pill */}
            <span className="hidden items-center gap-1.5 rounded-md px-2 py-0.5 font-mono text-[10.5px] tracking-[0.02em] text-[var(--fg-muted)] lg:inline-flex">
              {!isOnline ? (
                <>
                  <WifiOff className="h-3 w-3 text-[var(--warn)]" aria-hidden="true" />
                  <span className="text-[var(--warn)]">Offline</span>
                </>
              ) : reloading ? (
                <>
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  <span>Reloading</span>
                </>
              ) : reloadedNotice ? (
                <span className="text-[var(--ok)]">Reloaded</span>
              ) : saving ? (
                <>
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  <span>Saving</span>
                </>
              ) : justSaved ? (
                <span className="text-[var(--ok)]">Saved</span>
              ) : !sessionSecrets ? (
                <span className="text-[var(--warn)]">Unencrypted draft</span>
              ) : dirty ? (
                <span className="text-[var(--warn)]">Unsaved</span>
              ) : (
                <span className="text-[var(--ok)]">Synced</span>
              )}
            </span>
          </div>

          {/* Right: Mode + Search/Command + Copy + Reload + Save + Lock + More + Theme */}
          <div className="flex items-center gap-1 sm:gap-1.5">
            {/* Write / Split / Read Switcher */}
            <div
              role="group"
              aria-label="Editor view mode"
              className="inline-flex rounded-md border border-[var(--border)] bg-[var(--sidebar)] p-0.5"
            >
              <button
                type="button"
                onClick={() => setMode('edit')}
                aria-pressed={mode === 'edit'}
                title="Write mode"
                aria-label="Write mode"
                className={`cursor-pointer inline-flex h-6 items-center gap-1 rounded px-2 text-[12px] font-medium transition-colors duration-150 ${
                  mode === 'edit'
                    ? 'bg-[var(--surface)] text-[var(--fg)] shadow-xs'
                    : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
                }`}
              >
                <Edit3 className="h-3 w-3" aria-hidden="true" />
                <span className="hidden md:inline">Write</span>
              </button>
              <button
                type="button"
                onClick={() => setMode('split')}
                aria-pressed={mode === 'split'}
                title="Split preview"
                className={`cursor-pointer hidden h-6 items-center gap-1 rounded px-2 text-[12px] font-medium transition-colors duration-150 sm:inline-flex ${
                  mode === 'split'
                    ? 'bg-[var(--surface)] text-[var(--fg)] shadow-xs'
                    : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
                }`}
              >
                <Columns2 className="h-3 w-3" aria-hidden="true" />
                <span className="hidden md:inline">Split</span>
              </button>
              <button
                type="button"
                onClick={() => setMode('preview')}
                aria-pressed={mode === 'preview'}
                title="Read mode"
                aria-label="Read mode"
                className={`cursor-pointer inline-flex h-6 items-center gap-1 rounded px-2 text-[12px] font-medium transition-colors duration-150 ${
                  mode === 'preview'
                    ? 'bg-[var(--surface)] text-[var(--fg)] shadow-xs'
                    : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
                }`}
              >
                <Eye className="h-3 w-3" aria-hidden="true" />
                <span className="hidden md:inline">Read</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setAiOpen((v) => !v)}
              aria-pressed={aiOpen}
              title="AI Assistant (Cmd/Ctrl+J)"
              aria-label="Toggle AI Assistant"
              className={`cursor-pointer inline-flex h-7 items-center gap-1 rounded-md px-2 text-[12px] font-medium transition-colors duration-150 ${
                aiOpen
                  ? 'bg-[var(--accent-soft)] text-[var(--fg)]'
                  : 'text-[var(--fg-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]'
              }`}
            >
              <Bot className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden md:inline">AI</span>
            </button>

            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              title="Command palette (Cmd/Ctrl+K)"
              aria-label="Open command palette"
              className="cursor-pointer hidden h-7 w-7 items-center justify-center rounded-md text-[var(--fg-muted)] transition-colors duration-150 hover:bg-[var(--surface-hover)] hover:text-[var(--fg)] sm:inline-flex"
            >
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={handleCopyUrl}
              title="Copy workspace link"
              aria-label="Copy workspace link"
              className="cursor-pointer hidden h-7 w-7 items-center justify-center rounded-md text-[var(--fg-muted)] transition-colors duration-150 hover:bg-[var(--surface-hover)] hover:text-[var(--fg)] sm:inline-flex"
            >
              {copiedUrl ? (
                <Check className="h-3.5 w-3.5 text-[var(--ok)]" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={handleReloadClick}
              disabled={reloading || saving}
              title="Reload from server"
              aria-label="Reload from server"
              className="cursor-pointer hidden h-7 w-7 items-center justify-center rounded-md text-[var(--fg-muted)] transition-colors duration-150 hover:bg-[var(--surface-hover)] hover:text-[var(--fg)] disabled:opacity-45 sm:inline-flex"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${reloading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
            </button>

            <button
              type="button"
              onClick={() => void performSave()}
              disabled={saving || (Boolean(sessionSecrets) && !dirty)}
              title={sessionSecrets ? 'Save (Cmd/Ctrl+S)' : 'Encrypt & Save (Cmd/Ctrl+S)'}
              className="cursor-pointer inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-[var(--accent)] px-2.5 text-[12px] font-medium text-[var(--on-accent)] transition-colors duration-150 hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:bg-[var(--sidebar)] disabled:text-[var(--fg-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Save className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span className="hidden sm:inline lg:hidden">Save</span>
              <span className="hidden lg:inline">
                {sessionSecrets ? 'Save' : 'Encrypt & Save'}
              </span>
            </button>

            {sessionSecrets && (
              <button
                type="button"
                onClick={() => void lockNow()}
                title="Lock workspace (Cmd/Ctrl+Shift+L)"
                aria-label="Lock workspace"
                className="cursor-pointer inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--fg-muted)] transition-colors duration-150 hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]"
              >
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}

            {/* More Actions Menu */}
            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => setMenuOpen((o) => !o)}
                aria-expanded={menuOpen}
                aria-haspopup="menu"
                aria-label="More actions"
                title="More actions"
                className="cursor-pointer inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--fg-muted)] transition-colors duration-150 hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]"
              >
                <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
              </button>

              {menuOpen && (
                <div
                  role="menu"
                  onKeyDown={handleMenuKeyDown}
                  className="absolute right-0 z-30 mt-1.5 max-h-[calc(100dvh-4rem)] w-56 max-w-[calc(100vw-1rem)] overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1 shadow-popover"
                >
                  {(mode === 'edit' || mode === 'split') && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        setShowFormatToolbar((v) => !v);
                      }}
                      className="cursor-pointer flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-[12.5px] hover:bg-[var(--surface-hover)]"
                    >
                      <span>{showFormatToolbar ? 'Hide Formatting Bar' : 'Show Formatting Bar'}</span>
                      <span className="font-mono text-[11px] text-[var(--fg-muted)]">Aa</span>
                    </button>
                  )}

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      setFindOpen((v) => !v);
                    }}
                    className="cursor-pointer flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-[12.5px] hover:bg-[var(--surface-hover)]"
                  >
                    <span>Find in Note</span>
                    <span className="font-mono text-[11px] text-[var(--fg-muted)]">⌘F</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      handleFormatCurrentNote();
                    }}
                    className="cursor-pointer flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[12.5px] hover:bg-[var(--surface-hover)]"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                    <span>Format Obsidian Note</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      setFullWidth((w) => !w);
                    }}
                    className="cursor-pointer flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[12.5px] hover:bg-[var(--surface-hover)]"
                  >
                    {fullWidth ? (
                      <Minimize2 className="h-3.5 w-3.5 text-[var(--fg-muted)]" aria-hidden="true" />
                    ) : (
                      <Maximize2 className="h-3.5 w-3.5 text-[var(--fg-muted)]" aria-hidden="true" />
                    )}
                    <span>{fullWidth ? 'Reading Width (760px)' : 'Full Editor Width'}</span>
                  </button>

                  <div className="my-1 border-t border-[var(--border)]" />

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      setShareTabId(activeTab.id);
                    }}
                    className="cursor-pointer flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[12.5px] hover:bg-[var(--surface-hover)]"
                  >
                    <Share2 className="h-3.5 w-3.5 text-[var(--fg-muted)]" aria-hidden="true" />
                    <span>Share Note…</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      exportNoteTab(activeTab);
                    }}
                    className="cursor-pointer flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[12.5px] hover:bg-[var(--surface-hover)]"
                  >
                    <Download className="h-3.5 w-3.5 text-[var(--fg-muted)]" aria-hidden="true" />
                    <span>Export Note (.md)</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      handleExportAllNotes();
                    }}
                    className="cursor-pointer flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[12.5px] hover:bg-[var(--surface-hover)]"
                  >
                    <Download className="h-3.5 w-3.5 text-[var(--fg-muted)]" aria-hidden="true" />
                    <span>Export All Notes (.zip)</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      downloadFile(
                        `${slug}-backup.json`,
                        JSON.stringify(buildPayload(), null, 2),
                        'application/json'
                      );
                    }}
                    className="cursor-pointer flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[12.5px] hover:bg-[var(--surface-hover)]"
                  >
                    <Download className="h-3.5 w-3.5 text-[var(--fg-muted)]" aria-hidden="true" />
                    <span>Export Workspace (.json)</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      noteImportInputRef.current?.click();
                    }}
                    className="cursor-pointer flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[12.5px] hover:bg-[var(--surface-hover)]"
                  >
                    <Upload className="h-3.5 w-3.5 text-[var(--fg-muted)]" aria-hidden="true" />
                    <span>Import .md / .pdf…</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      importInputRef.current?.click();
                    }}
                    className="cursor-pointer flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[12.5px] hover:bg-[var(--surface-hover)]"
                  >
                    <Upload className="h-3.5 w-3.5 text-[var(--fg-muted)]" aria-hidden="true" />
                    <span>Import Workspace (.json)</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      void handlePrint();
                    }}
                    disabled={!!workspacePrintTabs}
                    className="cursor-pointer flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[12.5px] hover:bg-[var(--surface-hover)] disabled:opacity-50"
                  >
                    <Printer className="h-3.5 w-3.5 text-[var(--fg-muted)]" aria-hidden="true" />
                    <span>Print / Save as PDF</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      setWorkspacePrintTabs(tabs);
                    }}
                    disabled={!!workspacePrintTabs}
                    className="cursor-pointer flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[12.5px] hover:bg-[var(--surface-hover)] disabled:opacity-50"
                  >
                    <Printer className="h-3.5 w-3.5 text-[var(--fg-muted)]" aria-hidden="true" />
                    <span>Export Workspace as PDF</span>
                  </button>

                  {trash.length > 0 && (
                    <>
                      <div className="my-1 border-t border-[var(--border)]" />
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenuOpen(false);
                          setTrashOpen(true);
                        }}
                        className="cursor-pointer flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[12.5px] hover:bg-[var(--surface-hover)]"
                      >
                        <Trash2 className="h-3.5 w-3.5 text-[var(--fg-muted)]" aria-hidden="true" />
                        <span>Trash ({trash.length})</span>
                      </button>
                    </>
                  )}

                  <div className="my-1 border-t border-[var(--border)]" />

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      setSettingsSection('editor');
                    }}
                    className="cursor-pointer flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[12.5px] hover:bg-[var(--surface-hover)]"
                  >
                    <Settings className="h-3.5 w-3.5 text-[var(--fg-muted)]" aria-hidden="true" />
                    <span>Workspace Settings</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      setShortcutsOpen(true);
                    }}
                    className="cursor-pointer flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[12.5px] hover:bg-[var(--surface-hover)]"
                  >
                    <Keyboard className="h-3.5 w-3.5 text-[var(--fg-muted)]" aria-hidden="true" />
                    <span>Keyboard Shortcuts</span>
                  </button>

                  {sessionSecrets && (
                    <>
                      <div className="my-1 border-t border-[var(--border)]" />
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenuOpen(false);
                          setChangePwError(null);
                          setChangePwOpen(true);
                        }}
                        className="cursor-pointer flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[12.5px] hover:bg-[var(--surface-hover)]"
                      >
                        <KeyRound className="h-3.5 w-3.5 text-[var(--fg-muted)]" aria-hidden="true" />
                        <span>Change Password</span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenuOpen(false);
                          setDeleteError(null);
                          setDeleteOpen(true);
                        }}
                        className="cursor-pointer flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[12.5px] text-[var(--danger)] hover:bg-[var(--danger-soft)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Delete Workspace</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            <ThemeToggle theme={theme} onToggle={onToggleTheme} />
          </div>
        </div>
      </header>

      {/* Error / Offline Strip */}
      {(!isOnline || saveError) && (
        <div
          role="alert"
          className={`flex items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-1.5 text-[12px] print:hidden ${
            saveError
              ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
              : 'bg-[var(--warn-soft)] text-[var(--warn)]'
          }`}
        >
          <div className="flex items-center gap-2">
            {saveError ? (
              <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>
              {saveError || 'You are offline. Changes remain in memory until connection resumes.'}
            </span>
          </div>
          {saveError && (
            <button
              type="button"
              onClick={() => setSaveError(null)}
              aria-label="Dismiss error"
              className="cursor-pointer rounded p-0.5 hover:opacity-75"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      {/* Main Desktop Shell: Left Sidebar + Editor Canvas */}
      <div className="flex min-h-0 flex-1 overflow-hidden print:block print:overflow-visible">
        <Sidebar
          slug={slug}
          tabs={tabs}
          activeTabId={activeTab.id}
          open={sidebarOpen}
          mobileOpen={mobileSidebarOpen}
          width={sidebarWidth}
          searchQuery={searchQuery}
          searchInputRef={searchInputRef}
          searchShortcut={shortcuts.searchNotes}
          onSearchChange={setSearchQuery}
          onSelectTab={setActiveTabId}
          onCreateTab={() => handleAddTab()}
          onCreateTabInFolder={(folder) => handleAddTab(folder)}
          onRenameTab={handleRenameTab}
          onDuplicateTab={handleDuplicateTab}
          onDeleteTab={handleDeleteTab}
          onReorderTab={handleReorderTab}
          onMoveTabToFolder={handleMoveTabToFolder}
          onExportTab={handleExportTab}
          onShareTab={handleShareTab}
          onOpenSettings={() => setSettingsSection('editor')}
          onOpenShortcuts={() => setShortcutsOpen(true)}
          onCloseMobile={() => setMobileSidebarOpen(false)}
          onStartResize={startSidebarResize}
          onStepResize={(delta) => setSidebarWidth((w) => clamp(w + delta, 180, 480))}
          onResetResize={() => setSidebarWidth(DEFAULT_PREFS.sidebarWidth)}
        />

        {/* Editor & Preview Column */}
        <div className="relative flex min-w-0 flex-1 flex-col bg-[var(--bg)] print:block">
          <FindInNoteBar
            open={findOpen}
            content={activeTab.content}
            onClose={() => {
              setFindOpen(false);
              setFindHighlight(null);
              editorRef.current?.focus();
            }}
            onQueryChange={() => setFindHighlight(null)}
            onSelectMatch={(start, end, query, index) => {
              setFindHighlight({ query, index });
              // In Read mode the preview is highlighted and scrolled instead.
              if (mode === 'preview') return;
              window.requestAnimationFrame(() => {
                const el = editorRef.current;
                if (!el) return;
                el.focus();
                el.setSelectionRange(start, end);
              });
            }}
          />

          <main className="relative flex min-h-0 flex-1 overflow-hidden print:block print:overflow-visible">
            <div
              ref={splitContainerRef}
              className="flex h-full w-full flex-col md:flex-row print:block print:h-auto"
            >
              {(mode === 'edit' || mode === 'split') && (
                <div
                  style={
                    mode === 'split'
                      ? ({ '--split-size': `${splitRatio * 100}%` } as React.CSSProperties)
                      : undefined
                  }
                  className={`flex min-h-0 min-w-0 flex-col overflow-x-hidden overflow-y-auto ${
                    mode === 'split'
                      ? 'h-[var(--split-size)] shrink-0 md:h-full md:w-[var(--split-size)]'
                      : 'h-full flex-1'
                  }`}
                >
                  <div
                    ref={writeColumnRef}
                    style={mode === 'split' || fullWidth ? undefined : { maxWidth: `${writeWidth}px` }}
                    className={`relative mx-auto flex w-full flex-1 flex-col px-5 pt-6 pb-16 sm:px-8 sm:pt-8 ${
                      fullWidth || mode === 'split' ? 'max-w-none' : ''
                    }`}
                  >
                    {mode === 'edit' && renderColumnResizeHandles(writeColumnRef, writeWidth, setWriteWidth, 'Write')}
                    {/* Editable Note Title */}
                    <input
                      type="text"
                      value={activeTab.title}
                      onChange={(e) => handleRenameTab(activeTab.id, e.target.value)}
                      placeholder="Note title"
                      aria-label="Note title"
                      className="mb-3 w-full bg-transparent text-[22px] font-semibold tracking-tight text-[var(--fg)] placeholder:text-[var(--fg-muted)]/45 focus:outline-none sm:text-[24px]"
                    />

                    <label htmlFor="cipherpad-editor" className="sr-only">
                      Note body for {activeTab.title}
                    </label>
                    <div className="relative flex min-h-[320px] flex-1">
                      {visibleAiEdit && (
                        <div
                          ref={aiEditHighlightRef}
                          aria-hidden="true"
                          style={editorStyle}
                          className={`ai-edit-highlight ${editorFontFamilyClass}`}
                        >
                          {visibleAiEdit.ranges.map(({ start, end }, index, ranges) => (
                            <span key={start}>
                              {visibleAiEdit.text.slice(ranges[index - 1]?.end ?? 0, start)}
                              <mark className={start === end ? 'ai-edit-deletion' : undefined}>
                                {visibleAiEdit.text.slice(start, end)}
                              </mark>
                            </span>
                          ))}
                          {visibleAiEdit.text.slice(visibleAiEdit.ranges.at(-1)?.end)}
                          {'\u200b'}
                        </div>
                      )}
                      <textarea
                        ref={editorRef}
                        id="cipherpad-editor"
                        value={activeTab.content}
                        onChange={(e) => handleContentChange(e.target.value)}
                        onPaste={handleEditorPaste}
                        onKeyDown={handleEditorKeyDown}
                        onSelect={updateSelectionState}
                        onKeyUp={updateSelectionState}
                        onMouseUp={updateSelectionState}
                        onScroll={(e) => {
                          if (aiEditHighlightRef.current) {
                            aiEditHighlightRef.current.scrollTop = e.currentTarget.scrollTop;
                          }
                        }}
                        onBlur={() => {
                          // Delay clearing so clicks on SelectionToolbar succeed cleanly
                          window.setTimeout(() => {
                            if (document.activeElement !== editorRef.current) {
                              setHasSelection(false);
                            }
                          }, 150);
                        }}
                        placeholder="Start writing or paste Obsidian / LaTeX notes..."
                        spellCheck
                        style={editorStyle}
                        className={`relative w-full flex-1 resize-none bg-transparent text-[var(--fg)] placeholder:text-[var(--fg-muted)]/45 focus:outline-none [scrollbar-gutter:stable] ${editorFontFamilyClass}`}
                      />
                    </div>
                  </div>
                </div>
              )}

              {mode === 'split' && (
                <ResizeHandle
                  orientation={isDesktop ? 'vertical' : 'horizontal'}
                  label="Resize split panes"
                  value={Math.round(splitRatio * 100)}
                  min={20}
                  max={80}
                  step={3}
                  onStartDrag={startSplitResize}
                  onStep={(delta) => setSplitRatio((r) => clamp(Number((r + delta / 100).toFixed(3)), 0.2, 0.8))}
                  onReset={() => setSplitRatio(0.5)}
                  className="relative flex h-2 w-full shrink-0 cursor-row-resize items-center justify-center bg-[var(--border)]/60 transition-colors hover:bg-[var(--accent)]/30 focus-visible:bg-[var(--accent)]/40 md:h-full md:w-1.5 md:cursor-col-resize"
                  lineClassName="h-px w-8 rounded-full bg-[var(--fg-muted)]/45 group-hover:bg-[var(--accent)]/75 md:h-8 md:w-px"
                />
              )}

              {(mode === 'preview' || mode === 'split') && (
                <div
                  ref={previewContainerRef}
                  onClick={handlePreviewClick}
                  className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto px-5 py-6 sm:px-8 sm:py-8 print:h-auto print:overflow-visible print:px-0 print:py-0"
                >
                  <div
                    ref={readColumnRef}
                    style={mode === 'split' || fullWidth ? undefined : { maxWidth: `${readWidth}px` }}
                    className={`relative mx-auto min-h-full print:min-h-0 print:max-w-none ${
                      fullWidth || mode === 'split' ? 'max-w-none' : ''
                    }`}
                  >
                    {mode === 'preview' && renderColumnResizeHandles(readColumnRef, readWidth, setReadWidth, 'Read')}
                    {mode === 'preview' && (
                      <h1 className="mb-4 text-[24px] font-semibold tracking-tight text-[var(--fg)]">
                        {activeTab.title || 'Untitled'}
                      </h1>
                    )}
                    {!renderer ? (
                      <p className="py-12 text-center text-[13px] text-[var(--fg-muted)]">
                        Loading preview…
                      </p>
                    ) : activeTab.content.trim() ? (
                      <div
                        ref={proseRef}
                        className={proseClassName}
                        style={editorStyle}
                        dangerouslySetInnerHTML={{ __html: renderedMarkdown }}
                      />
                    ) : (
                      <p className="py-12 text-center text-[13px] text-[var(--fg-muted)]">
                        Nothing to preview yet.
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Contextual Formatting Toolbar (appears on selection or Aa toggle) */}
            {(hasSelection || showFormatToolbar) && (mode === 'edit' || mode === 'split') && (
              <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex justify-center px-3 print:hidden">
                <div className="pointer-events-auto">
                  <SelectionToolbar
                    visible
                    onWrap={runWrap}
                    onHighlight={runHighlight}
                    onLinePrefix={runLinePrefix}
                    onInsertBlock={runInsertBlock}
                    onFormatNote={handleFormatCurrentNote}
                    onAskAi={handleAskAiWithSelection}
                  />
                </div>
              </div>
            )}

            {/* Highlight toolbar for text selected in the Read preview */}
            {previewSelection && mode !== 'edit' && !hasSelection && (
              <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex justify-center px-3 print:hidden">
                <div
                  role="toolbar"
                  aria-label="Highlight selected text"
                  onMouseDown={(e) => e.preventDefault()}
                  className="pointer-events-auto flex max-w-[calc(100vw-1.5rem)] items-center gap-0.5 overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1 shadow-popover"
                >
                  <span className="inline-flex h-7 shrink-0 items-center px-1.5 text-[11.5px] font-medium text-[var(--fg-muted)]">
                    Highlight
                  </span>
                  {HIGHLIGHT_COLORS.map((color) => (
                    <button
                      key={color.id}
                      type="button"
                      onClick={() => applyPreviewHighlight(color.id)}
                      title={`Highlight selected text ${color.label}`}
                      aria-label={`Highlight selected text ${color.label}`}
                      className="cursor-pointer inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-colors duration-150 hover:bg-[var(--surface-hover)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
                    >
                      <span
                        className="h-4 w-4 rounded-full border border-black/15 shadow-xs"
                        style={{ backgroundColor: color.swatch }}
                        aria-hidden="true"
                      />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </main>

          {/* Undo Delete Toast */}
          {deletedUndo && (
            <div className="absolute right-4 bottom-10 z-30 flex items-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-[12.5px] shadow-popover print:hidden">
              <span>Deleted &ldquo;{deletedUndo.tab.title}&rdquo;</span>
              <button
                type="button"
                onClick={handleUndoDelete}
                className="cursor-pointer inline-flex items-center gap-1 font-medium text-[var(--accent)] hover:underline"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                <span>Undo</span>
              </button>
              <button
                type="button"
                onClick={() => setDeletedUndo(null)}
                aria-label="Dismiss undo"
                className="cursor-pointer text-[var(--fg-muted)] hover:text-[var(--fg)]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {/* Subtle Bottom Status Bar */}
          <footer className="flex h-7 shrink-0 items-center justify-between gap-3 border-t border-[var(--border)] bg-[var(--toolbar)] px-3 font-mono text-[10.5px] tracking-[0.02em] text-[var(--fg-muted)] sm:px-4 pb-safe print:hidden">
            <div className="flex items-center gap-3 truncate">
              <span className="inline-flex items-center gap-1.5">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    sessionSecrets ? 'bg-[var(--ok)]' : 'bg-[var(--warn)]'
                  }`}
                  aria-hidden="true"
                />
                <span>{sessionSecrets ? 'AES-256-GCM (Browser)' : 'Unencrypted draft'}</span>
              </span>
              <span className="hidden sm:inline">·</span>
              <span className="hidden sm:inline">
                {saving
                  ? 'Saving...'
                  : dirty && !isOnline
                    ? 'Will save when online'
                    : dirty
                      ? 'Unsaved changes'
                    : lastUpdatedAt
                      ? `Saved ${new Date(lastUpdatedAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}`
                      : 'Not saved yet'}
              </span>
              {formatNotice && <span className="text-[var(--ok)]">· {formatNotice}</span>}
            </div>

            <div className="flex shrink-0 items-center gap-3">
              <span>{stats.words} words</span>
              <span className="hidden sm:inline">{stats.chars} chars</span>
              <span className="capitalize">
                {mode === 'edit' ? 'Write' : mode === 'preview' ? 'Read' : 'Split'}
              </span>
            </div>
          </footer>
        </div>

        <AiChatPanel
          open={aiOpen}
          theme={theme}
          width={aiWidth}
          onStartResize={startAiResize}
          onStepResize={(delta) => setAiWidth((w) => clamp(w + delta, 280, 760))}
          onResetResize={() => setAiWidth(DEFAULT_PREFS.aiWidth)}
          onClose={() => setAiOpen(false)}
          messages={aiMessages}
          sending={aiSending}
          error={aiError}
          activeTab={activeTab}
          tabs={tabs}
          selectionText={aiSelection}
          onClearSelection={() => setAiSelection('')}
          contextScope={aiSettings.contextScope}
          hasKey={Boolean(aiSettings.apiKey.trim() || aiServerStatus?.serverConfigured)}
          opencodeLocked={opencodeLocked}
          opencodeUnlocked={opencodeUnlocked}
          onUnlockOpenCode={handleUnlockOpenCode}
          onLockOpenCode={handleLockOpenCode}
          onChangeScope={updateAiScope}
          aiSettings={aiSettings}
          aiServerStatus={aiServerStatus}
          fetchedModels={aiModels}
          fetchingModels={aiFetchingModels}
          fetchModelsError={aiModelsError}
          onChangeAiSettings={updateAiSettings}
          onFetchAiModels={() => void handleFetchAiModels()}
          onSend={(prompt) => void handleSendAiPrompt(prompt)}
          onCancel={() => {
            aiAbortRef.current?.abort();
            setAiSending(false);
          }}
          onClearChat={handleClearAiChat}
          onApplyAction={handleApplyAiAction}
          onRevertAction={handleRevertAiAction}
          onDismissAction={handleDismissAiAction}
          onOpenAiSettings={() => setSettingsSection('ai')}
          inputRef={aiInputRef}
        />
      </div>

      <input
        ref={importInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => void handleImportFile(e)}
      />

      <input
        ref={noteImportInputRef}
        type="file"
        accept=".md,.markdown,.mdx,.txt,.pdf,text/markdown,text/plain,application/pdf"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (files.length > 0) void importNoteFiles(files);
        }}
      />

      {dragActive && (
        <div className="pointer-events-none fixed inset-0 z-[60] flex items-center justify-center bg-[var(--bg)]/80 p-6 backdrop-blur-[1px] print:hidden">
          <div className="flex flex-col items-center gap-2 rounded-xl border-2 border-dashed border-[var(--accent)] bg-[var(--surface)] px-8 py-10 text-center shadow-popover">
            <Upload className="h-6 w-6 text-[var(--accent)]" aria-hidden="true" />
            <p className="text-[14px] font-medium text-[var(--fg)]">
              Drop Markdown or PDF files to add notes
            </p>
            <p className="text-[12px] text-[var(--fg-muted)]">
              .md, .markdown, .mdx, .txt up to 1 MB · .pdf up to 20 MB
            </p>
          </div>
        </div>
      )}

      {/* Command Palette (Cmd/Ctrl+K) */}
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        tabs={tabs}
        commands={paletteCommands}
        onSelectTab={(id) => {
          setActiveTabId(id);
          setMobileSidebarOpen(false);
        }}
      />

      {/* Workspace Settings Modal */}
      <Modal
        open={settingsSection !== null}
        onClose={() => setSettingsSection(null)}
        title="Workspace Settings"
      >
        <div
          role="group"
          aria-label="Settings sections"
          className="mb-4 grid grid-cols-2 rounded-md border border-[var(--border)] bg-[var(--sidebar)] p-0.5"
        >
          {([['editor', 'Editor'], ['ai', 'AI Assistant']] as const).map(([section, label]) => (
            <button
              key={section}
              type="button"
              aria-pressed={settingsSection === section}
              onClick={() => setSettingsSection(section)}
              className={`cursor-pointer rounded py-1.5 text-[12px] transition-colors ${
                settingsSection === section
                  ? 'bg-[var(--surface)] font-medium text-[var(--fg)] shadow-xs'
                  : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div hidden={settingsSection !== 'editor'} className="space-y-4 text-[13px]">
          <div>
            <span className="block text-[12px] font-medium text-[var(--fg-muted)]">
              Editor typeface
            </span>
            <div className="mt-1.5 grid grid-cols-3 rounded-md border border-[var(--border)] bg-[var(--sidebar)] p-0.5">
              {(['sans', 'serif', 'mono'] as WritingFont[]).map((fontKey) => (
                <button
                  key={fontKey}
                  type="button"
                  onClick={() => setWritingFont(fontKey)}
                  className={`cursor-pointer rounded py-1.5 text-[12px] capitalize transition-colors ${
                    writingFont === fontKey
                      ? 'bg-[var(--surface)] font-medium text-[var(--fg)] shadow-xs'
                      : 'text-[var(--fg-muted)]'
                  }`}
                >
                  {fontKey}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between text-[12px]">
              <span className="font-medium text-[var(--fg-muted)]">Editor font size</span>
              <span className="font-mono text-[var(--fg)]">{fontSize}px</span>
            </div>
            <input
              type="range"
              min={14}
              max={20}
              step={1}
              value={fontSize}
              onChange={(e) => setFontSize(Number(e.target.value))}
              aria-label="Editor font size"
              className="mt-2 w-full accent-[var(--accent)]"
            />
          </div>

          <label className="flex cursor-pointer items-center justify-between rounded-md border border-[var(--border)] px-3 py-2">
            <span>Full-width writing canvas</span>
            <input
              type="checkbox"
              checked={fullWidth}
              onChange={(e) => setFullWidth(e.target.checked)}
              className="h-4 w-4 accent-[var(--accent)]"
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between rounded-md border border-[var(--border)] px-3 py-2">
            <span>Auto-format Obsidian &amp; LaTeX paste</span>
            <input
              type="checkbox"
              checked={autoFormatPaste}
              onChange={(e) => setAutoFormatPaste(e.target.checked)}
              className="h-4 w-4 accent-[var(--accent)]"
            />
          </label>

          {sessionSecrets && (
            <label className="flex cursor-pointer items-center justify-between rounded-md border border-[var(--border)] px-3 py-2">
              <span>Auto-save encrypted changes</span>
              <input
                type="checkbox"
                checked={autoSave}
                onChange={(e) => setAutoSave(e.target.checked)}
                className="h-4 w-4 accent-[var(--accent)]"
              />
            </label>
          )}

        </div>

        {settingsSection === 'ai' && (
          <AiConfigForm
            idPrefix="modal-ai"
            settings={aiSettings}
            onChange={updateAiSettings}
            serverStatus={aiServerStatus}
            fetchedModels={aiModels}
            fetchingModels={aiFetchingModels}
            fetchModelsError={aiModelsError}
            onFetchModels={() => void handleFetchAiModels()}
            onUnlockOpenCode={handleUnlockOpenCode}
            onLockOpenCode={handleLockOpenCode}
          />
        )}
      </Modal>

      {/* Keyboard Shortcuts Reference & Config Modal */}
      <Modal
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
        title="Keyboard Shortcuts"
        description="Built-in and configurable workspace shortcuts."
        maxWidthClass="max-w-lg"
      >
        <div className="space-y-4 text-[13px]">
          <div className="divide-y divide-[var(--border)] rounded-md border border-[var(--border)]">
            {[
              ['Command palette', 'Cmd/Ctrl + K'],
              ['Toggle AI assistant', 'Cmd/Ctrl + J'],
              ['Save workspace', 'Cmd/Ctrl + S'],
              ['Lock workspace', 'Cmd/Ctrl + Shift + L'],
              ['Find in note', 'Cmd/Ctrl + F'],
              ['Bold / Italic / Highlight', 'Cmd/Ctrl + B / I / Shift+H'],
              ['Dismiss menu or dialog', 'Esc'],
            ].map(([label, keys]) => (
              <div key={label} className="flex items-center justify-between px-3 py-2">
                <span className="text-[var(--fg)]">{label}</span>
                <kbd className="rounded border border-[var(--border)] bg-[var(--sidebar)] px-2 py-0.5 font-mono text-[11px] text-[var(--fg-muted)]">
                  {keys}
                </kbd>
              </div>
            ))}
          </div>

          <div>
            <p className="mb-2 text-[12px] font-medium text-[var(--fg-muted)]">
              Configurable shortcuts
            </p>
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3">
                <label htmlFor="sc-sidebar" className="text-[var(--fg)]">
                  Toggle sidebar
                </label>
                <select
                  id="sc-sidebar"
                  value={shortcuts.toggleSidebar}
                  onChange={(e) => updateShortcut('toggleSidebar', e.target.value)}
                  className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-1 font-mono text-[12px]"
                >
                  <option value="Mod+\">Cmd/Ctrl + \</option>
                  <option value="Alt+S">Alt + S</option>
                </select>
              </div>
              <div className="flex items-center justify-between gap-3">
                <label htmlFor="sc-search" className="text-[var(--fg)]">
                  Search notes
                </label>
                <select
                  id="sc-search"
                  value={shortcuts.searchNotes}
                  onChange={(e) => updateShortcut('searchNotes', e.target.value)}
                  className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-1 font-mono text-[12px]"
                >
                  <option value="Mod+Shift+F">Cmd/Ctrl + Shift + F</option>
                  <option value="Alt+F">Alt + F</option>
                </select>
              </div>
              <div className="flex items-center justify-between gap-3">
                <label htmlFor="sc-new" className="text-[var(--fg)]">
                  New note
                </label>
                <select
                  id="sc-new"
                  value={shortcuts.newNote}
                  onChange={(e) => updateShortcut('newNote', e.target.value)}
                  className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-1 font-mono text-[12px]"
                >
                  <option value="Alt+N">Alt + N</option>
                  <option value="Mod+Shift+N">Cmd/Ctrl + Shift + N</option>
                </select>
              </div>
            </div>
          </div>
        </div>
      </Modal>

      {/* Set Password Modal (First Encryption) */}
      <Modal
        open={setPasswordOpen}
        onClose={() => setSetPasswordOpen(false)}
        title="Encrypt & Save Workspace"
        description={`Create a password for /${slug}. Encryption runs locally in your browser.`}
      >
        <form onSubmit={handleCreateFirstEncryption} className="space-y-4">
          <PasswordInput
            id="new-pad-pw"
            label="Password"
            value={newPadPassword}
            onChange={(e) => setNewPadPassword(e.target.value)}
            placeholder="Choose a strong password"
            helperText="At least 8 characters. A longer passphrase is stronger."
            minLength={8}
            autoComplete="new-password"
            autoFocus
          />

          <PasswordInput
            id="new-pad-pw-confirm"
            label="Confirm password"
            value={newPadConfirm}
            onChange={(e) => setNewPadConfirm(e.target.value)}
            placeholder="Re-enter password"
            autoComplete="new-password"
          />

          <p className="rounded-md border border-[var(--warn)]/30 bg-[var(--warn-soft)] px-3 py-2 text-[12px] leading-relaxed text-[var(--warn)]">
            No recovery possible: CipherPad never transmits or stores your password. If you lose it,
            encrypted notes cannot be recovered.
          </p>

          {setPasswordError && (
            <p role="alert" className="text-[12.5px] font-medium text-[var(--danger)]">
              {setPasswordError}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setSetPasswordOpen(false)}
              className="cursor-pointer rounded-md border border-[var(--border)] px-3.5 py-1.5 text-[12.5px] font-medium text-[var(--fg)] hover:bg-[var(--surface-hover)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="cursor-pointer inline-flex items-center gap-2 rounded-md bg-[var(--accent)] px-3.5 py-1.5 text-[12.5px] font-medium text-[var(--on-accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
              <span>Encrypt &amp; Save</span>
            </button>
          </div>
        </form>
      </Modal>

      {/* Change Password Modal */}
      <Modal
        open={changePwOpen}
        onClose={() => setChangePwOpen(false)}
        title="Change Password"
        description="Re-encrypts all notes locally with a new key and write verifier."
      >
        <form onSubmit={handleChangePassword} className="space-y-4">
          <PasswordInput
            id="change-pw-next"
            label="New password"
            value={nextPassword}
            onChange={(e) => setNextPassword(e.target.value)}
            placeholder="Enter new password"
            helperText="At least 8 characters. A longer passphrase is stronger."
            minLength={8}
            autoComplete="new-password"
            autoFocus
          />
          <PasswordInput
            id="change-pw-confirm"
            label="Confirm new password"
            value={nextPasswordConfirm}
            onChange={(e) => setNextPasswordConfirm(e.target.value)}
            placeholder="Re-enter new password"
            autoComplete="new-password"
          />

          {changePwError && (
            <p role="alert" className="text-[12.5px] font-medium text-[var(--danger)]">
              {changePwError}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setChangePwOpen(false)}
              className="cursor-pointer rounded-md border border-[var(--border)] px-3.5 py-1.5 text-[12.5px] font-medium text-[var(--fg)] hover:bg-[var(--surface-hover)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={changingPw}
              className="cursor-pointer inline-flex items-center gap-2 rounded-md bg-[var(--accent)] px-3.5 py-1.5 text-[12.5px] font-medium text-[var(--on-accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60"
            >
              {changingPw && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
              <span>Update Password</span>
            </button>
          </div>
        </form>
      </Modal>

      {/* Delete Workspace Modal */}
      <Modal
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title="Delete Workspace"
        description={`Permanently deletes /${slug} and all encrypted notes from the server.`}
      >
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 rounded-md border border-[var(--danger)]/30 bg-[var(--danger-soft)] p-3 text-[12.5px] text-[var(--danger)]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p>This action cannot be undone. Export a backup first if you need a copy.</p>
          </div>

          {deleteError && (
            <p role="alert" className="text-[12.5px] font-medium text-[var(--danger)]">
              {deleteError}
            </p>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDeleteOpen(false)}
              className="cursor-pointer rounded-md border border-[var(--border)] px-3.5 py-1.5 text-[12.5px] font-medium text-[var(--fg)] hover:bg-[var(--surface-hover)]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleDeletePad}
              disabled={deleting}
              className="cursor-pointer inline-flex items-center gap-2 rounded-md bg-[var(--danger)] px-3.5 py-1.5 text-[12.5px] font-medium text-white hover:opacity-90 disabled:opacity-60"
            >
              {deleting && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
              <span>Delete Permanently</span>
            </button>
          </div>
        </div>
      </Modal>

      {/* Concurrent Conflict Modal */}
      <Modal
        open={conflictOpen}
        onClose={() => setConflictOpen(false)}
        title="Sync Conflict Detected"
        description="This workspace was updated elsewhere since you opened it."
      >
        <div className="space-y-4 text-[13px] text-[var(--fg-muted)]">
          <p>Reload the server version or overwrite it with your current changes.</p>
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={async () => {
                setConflictOpen(false);
                await performReload();
              }}
              className="cursor-pointer rounded-md border border-[var(--border)] px-3.5 py-1.5 text-[12.5px] font-medium text-[var(--fg)] hover:bg-[var(--surface-hover)]"
            >
              Reload from server
            </button>
            <button
              type="button"
              onClick={() => {
                setConflictOpen(false);
                void performSave(conflictCurrentVersion ?? undefined);
              }}
              className="cursor-pointer rounded-md bg-[var(--accent)] px-3.5 py-1.5 text-[12.5px] font-medium text-[var(--on-accent)] hover:bg-[var(--accent-hover)]"
            >
              Overwrite server copy
            </button>
          </div>
        </div>
      </Modal>

      {/* Share Note Modal */}
      <ShareNoteModal
        open={Boolean(shareTabId)}
        onClose={() => setShareTabId(null)}
        tab={tabs.find((t) => t.id === shareTabId) ?? activeTab}
      />

      {/* Trash Modal */}
      <Modal
        open={trashOpen}
        onClose={() => setTrashOpen(false)}
        title="Trash"
        description="Deleted notes stay here until you reload or lock the workspace."
        maxWidthClass="max-w-lg"
      >
        {trash.length === 0 ? (
          <p className="py-4 text-center text-[13px] text-[var(--fg-muted)]">Trash is empty.</p>
        ) : (
          <ul className="max-h-80 space-y-1.5 overflow-y-auto">
            {trash.map((item) => (
              <li
                key={item.tab.id}
                className="flex items-start justify-between gap-3 rounded-md border border-[var(--border)] px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-medium text-[var(--fg)]">
                    {item.tab.title || 'Untitled'}
                  </p>
                  <p className="truncate text-[11.5px] text-[var(--fg-muted)]">
                    {formatNotePreview(item.tab.content)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => restoreFromTrash(item.tab.id)}
                  className="cursor-pointer inline-flex shrink-0 items-center gap-1 rounded-md border border-[var(--border)] px-2.5 py-1 text-[12px] font-medium text-[var(--fg)] hover:bg-[var(--surface-hover)]"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  <span>Restore</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Modal>

      {/* Import Workspace Confirmation Modal */}
      <Modal
        open={Boolean(importConfirm)}
        onClose={() => setImportConfirm(null)}
        title="Import Workspace"
        description="This replaces the notes in the current workspace."
      >
        <div className="space-y-4 text-[13px] text-[var(--fg-muted)]">
          <p>
            The backup contains{' '}
            <strong className="text-[var(--fg)]">
              {importConfirm?.tabs.length ?? 0}{' '}
              {(importConfirm?.tabs.length ?? 0) === 1 ? 'note' : 'notes'}
            </strong>
            . Current notes in /{slug} will be replaced. Export a backup first if you need a copy.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setImportConfirm(null)}
              className="cursor-pointer rounded-md border border-[var(--border)] px-3.5 py-1.5 text-[12.5px] font-medium text-[var(--fg)] hover:bg-[var(--surface-hover)]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                if (!importConfirm) return;
                setTabs(importConfirm.tabs);
                setActiveTabId(importConfirm.activeTabId);
                setDirty(true);
                setImportConfirm(null);
                showTempNotice(`Imported ${importConfirm.tabs.length} notes`);
              }}
              className="cursor-pointer rounded-md bg-[var(--accent)] px-3.5 py-1.5 text-[12.5px] font-medium text-[var(--on-accent)] hover:bg-[var(--accent-hover)]"
            >
              Import &amp; Replace
            </button>
          </div>
        </div>
      </Modal>

      {/* Reload Confirmation Modal */}
      <Modal
        open={reloadConfirmOpen}
        onClose={() => setReloadConfirmOpen(false)}
        title="Reload From Server"
        description="You have unsaved changes in this workspace."
      >
        <div className="space-y-4 text-[13px] text-[var(--fg-muted)]">
          <p>Reloading discards your unsaved edits and loads the latest version from the server.</p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setReloadConfirmOpen(false)}
              className="cursor-pointer rounded-md border border-[var(--border)] px-3.5 py-1.5 text-[12.5px] font-medium text-[var(--fg)] hover:bg-[var(--surface-hover)]"
            >
              Keep editing
            </button>
            <button
              type="button"
              onClick={async () => {
                setReloadConfirmOpen(false);
                await performReload();
              }}
              className="cursor-pointer rounded-md bg-[var(--accent)] px-3.5 py-1.5 text-[12.5px] font-medium text-[var(--on-accent)] hover:bg-[var(--accent-hover)]"
            >
              Discard &amp; Reload
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

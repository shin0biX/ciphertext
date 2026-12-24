import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import {
  ChevronDown,
  ChevronRight,
  CopyPlus,
  Download,
  FileText,
  Folder,
  FolderPlus,
  Keyboard,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Settings,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import { folderDisplayName, listFolders, normalizeFolder } from '../lib/folders';
import { formatNotePreview } from '../lib/formatter';
import type { NoteTab } from '../lib/types';
import { ResizeHandle } from './ResizeHandle';

interface SidebarProps {
  slug: string;
  tabs: NoteTab[];
  activeTabId: string;
  open: boolean;
  mobileOpen: boolean;
  width: number;
  searchQuery: string;
  searchInputRef: RefObject<HTMLInputElement | null>;
  searchShortcut?: string;
  onSearchChange: (q: string) => void;
  onSelectTab: (id: string) => void;
  onCreateTab: () => void;
  onCreateTabInFolder: (folder: string) => void;
  onRenameTab: (id: string, title: string) => void;
  onDuplicateTab: (id: string) => void;
  onDeleteTab: (id: string) => void;
  onReorderTab: (sourceId: string, targetId: string) => void;
  onMoveTabToFolder: (id: string, folder: string) => void;
  onExportTab: (id: string) => void;
  onShareTab: (id: string) => void;
  onOpenSettings: () => void;
  onOpenShortcuts: () => void;
  onCloseMobile: () => void;
  onStartResize: (e: React.PointerEvent) => void;
  onStepResize: (delta: number) => void;
  onResetResize: () => void;
}

function formatShortTime(ts: number): string {
  const date = new Date(ts);
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (sameDay) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function formatShortcutLabel(combo: string): string {
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
  return combo
    .split('+')
    .map((part) => {
      if (part === 'Mod') return isMac ? '⌘' : 'Ctrl';
      if (part === 'Shift') return isMac ? '⇧' : 'Shift';
      if (part === 'Alt') return isMac ? '⌥' : 'Alt';
      return part;
    })
    .join(isMac ? '' : '+');
}

export function Sidebar({
  slug,
  tabs,
  activeTabId,
  open,
  mobileOpen,
  width,
  searchQuery,
  searchInputRef,
  searchShortcut = 'Mod+Shift+F',
  onSearchChange,
  onSelectTab,
  onCreateTab,
  onCreateTabInFolder,
  onRenameTab,
  onDuplicateTab,
  onDeleteTab,
  onReorderTab,
  onMoveTabToFolder,
  onExportTab,
  onShareTab,
  onOpenSettings,
  onOpenShortcuts,
  onCloseMobile,
  onStartResize,
  onStepResize,
  onResetResize,
}: SidebarProps) {
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [dragOverFolder, setDragOverFolder] = useState<string | null>(null);
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(new Set());
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [moveDialog, setMoveDialog] = useState<{
    tabId: string;
    folder: string;
    newFolder: string;
  } | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    tabId: string;
    x: number;
    y: number;
  } | null>(null);
  const contextRef = useRef<HTMLDivElement>(null);
  const previewCacheRef = useRef(new Map<string, { content: string; preview: string }>());

  // Cache each note preview so unchanged notes are not re-formatted on every render.
  const previews = useMemo(() => {
    const cache = previewCacheRef.current;
    const result = new Map<string, string>();
    for (const tab of tabs) {
      const hit = cache.get(tab.id);
      if (hit && hit.content === tab.content) {
        result.set(tab.id, hit.preview);
      } else {
        const preview = formatNotePreview(tab.content);
        cache.set(tab.id, { content: tab.content, preview });
        result.set(tab.id, preview);
      }
    }
    const liveIds = new Set(tabs.map((t) => t.id));
    for (const id of Array.from(cache.keys())) {
      if (!liveIds.has(id)) cache.delete(id);
    }
    return result;
  }, [tabs]);

  const filteredTabs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return tabs;
    return tabs.filter(
      (t) => t.title.toLowerCase().includes(q) || t.content.toLowerCase().includes(q)
    );
  }, [tabs, searchQuery]);

  const folders = useMemo(() => listFolders(tabs), [tabs]);
  const isSearching = searchQuery.trim().length > 0;
  const groupedTabs = useMemo(() => {
    const root: NoteTab[] = [];
    const byFolder = new Map<string, NoteTab[]>();
    for (const tab of filteredTabs) {
      const folder = normalizeFolder(tab.folder);
      if (!folder) {
        root.push(tab);
      } else {
        const list = byFolder.get(folder) ?? [];
        list.push(tab);
        byFolder.set(folder, list);
      }
    }
    return { root, byFolder };
  }, [filteredTabs]);

  useEffect(() => {
    if (!contextMenu) return;
    const closeOnOutside = (e: MouseEvent) => {
      if (contextRef.current && !contextRef.current.contains(e.target as Node)) {
        setContextMenu(null);
      }
    };
    const closeOnEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContextMenu(null);
    };
    window.addEventListener('mousedown', closeOnOutside);
    window.addEventListener('keydown', closeOnEsc);
    window.requestAnimationFrame(() => {
      contextRef.current?.querySelector<HTMLButtonElement>('button[role="menuitem"]')?.focus();
    });
    return () => {
      window.removeEventListener('mousedown', closeOnOutside);
      window.removeEventListener('keydown', closeOnEsc);
    };
  }, [contextMenu]);

  useEffect(() => {
    if (!moveDialog) return;
    const closeOnEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoveDialog(null);
    };
    window.addEventListener('keydown', closeOnEsc);
    return () => window.removeEventListener('keydown', closeOnEsc);
  }, [moveDialog]);

  const handleContextMenuKeyDown = (e: React.KeyboardEvent) => {
    const buttons = Array.from(
      contextRef.current?.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]') ?? []
    );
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
      setContextMenu(null);
    }
  };

  const startRename = (tab: NoteTab) => {
    setRenamingId(tab.id);
    setRenameValue(tab.title);
    setContextMenu(null);
  };

  const commitRename = () => {
    if (!renamingId) return;
    const trimmed = renameValue.trim();
    if (trimmed) {
      onRenameTab(renamingId, trimmed);
    }
    setRenamingId(null);
  };

  const openContextAt = (tabId: string, clientX: number, clientY: number) => {
    const menuWidth = 184;
    const menuHeight = 230;
    const x = Math.min(clientX, window.innerWidth - menuWidth - 8);
    const y = Math.min(clientY, window.innerHeight - menuHeight - 8);
    setContextMenu({ tabId, x: Math.max(8, x), y: Math.max(8, y) });
  };

  const toggleFolder = (folder: string) => {
    setCollapsedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(folder)) next.delete(folder);
      else next.add(folder);
      return next;
    });
  };

  const submitNewFolder = () => {
    const normalized = normalizeFolder(newFolderName);
    if (!normalized) return;
    onCreateTabInFolder(normalized);
    setNewFolderName('');
    setCreatingFolder(false);
  };

  const submitMove = () => {
    if (!moveDialog) return;
    const chosen = normalizeFolder(moveDialog.newFolder.trim() || moveDialog.folder);
    onMoveTabToFolder(moveDialog.tabId, chosen);
    setMoveDialog(null);
  };

  const renderTabRow = (tab: NoteTab) => {
    const isActive = tab.id === activeTabId;
    const isRenaming = renamingId === tab.id;
    return (
      <div
        key={tab.id}
        role="listitem"
        draggable={!isRenaming}
        onContextMenu={(e) => {
          e.preventDefault();
          openContextAt(tab.id, e.clientX, e.clientY);
        }}
        onDragStart={(e) => {
          if (isRenaming) return;
          setDraggingId(tab.id);
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', tab.id);
        }}
        onDragOver={(e) => {
          if (!draggingId || draggingId === tab.id) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          if (dragOverId !== tab.id) setDragOverId(tab.id);
        }}
        onDragLeave={() => {
          if (dragOverId === tab.id) setDragOverId(null);
        }}
        onDrop={(e) => {
          e.preventDefault();
          const sourceId = draggingId ?? e.dataTransfer.getData('text/plain');
          if (sourceId && sourceId !== tab.id) {
            onReorderTab(sourceId, tab.id);
          }
          setDraggingId(null);
          setDragOverId(null);
          setDragOverFolder(null);
        }}
        onDragEnd={() => {
          setDraggingId(null);
          setDragOverId(null);
          setDragOverFolder(null);
        }}
        className={`group relative rounded-md px-2.5 py-2 transition-colors duration-150 ${
          isActive
            ? 'bg-[var(--accent-soft)]'
            : 'hover:bg-[var(--surface-hover)]/70'
        } ${draggingId === tab.id ? 'opacity-50' : ''} ${
          dragOverId === tab.id && draggingId !== tab.id ? 'ring-2 ring-[var(--accent)]' : ''
        }`}
      >
        {isActive && (
          <span
            className="absolute inset-y-1.5 left-0 w-[2px] rounded-none bg-[var(--accent)]"
            aria-hidden="true"
          />
        )}

        {isRenaming ? (
          <input
            type="text"
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            onBlur={commitRename}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitRename();
              if (e.key === 'Escape') setRenamingId(null);
            }}
            autoFocus
            aria-label="Note title"
            className="w-full rounded border border-[var(--accent)] bg-[var(--bg)] px-1.5 py-0.5 text-[13px] font-medium text-[var(--fg)] focus:outline-none"
          />
        ) : (
          <div className="flex items-start justify-between gap-1.5">
            <button
              type="button"
              onClick={() => {
                onSelectTab(tab.id);
                onCloseMobile();
              }}
              onDoubleClick={() => startRename(tab)}
              className="cursor-pointer min-w-0 flex-1 text-left focus-visible:outline-none"
            >
              <div className="flex items-baseline justify-between gap-2">
                <span
                  className={`truncate text-[13px] ${
                    isActive ? 'font-semibold text-[var(--fg)]' : 'font-medium text-[var(--fg)]'
                  }`}
                >
                  {tab.title || 'Untitled'}
                </span>
                <span className="shrink-0 font-mono text-[10px] text-[var(--fg-muted)]">
                  {formatShortTime(tab.updatedAt)}
                </span>
              </div>
              <p className="mt-0.5 line-clamp-2 text-[11.5px] leading-snug text-[var(--fg-muted)]">
                {previews.get(tab.id) ?? formatNotePreview(tab.content)}
              </p>
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                const rect = e.currentTarget.getBoundingClientRect();
                openContextAt(tab.id, rect.right, rect.bottom + 4);
              }}
              aria-label={`Actions for ${tab.title}`}
              className="cursor-pointer mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--fg-muted)] opacity-0 transition-opacity duration-150 hover:bg-[var(--surface-hover)] hover:text-[var(--fg)] group-hover:opacity-100 focus-visible:opacity-100"
            >
              <MoreHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    );
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[var(--sidebar)] text-[var(--fg)] select-none">
      {/* Workspace Header */}
      <div className="flex items-center justify-between gap-2 px-3 pt-3 pb-2">
        <div className="min-w-0">
          <p className="truncate font-mono text-[12px] font-medium text-[var(--fg)]">/{slug}</p>
          <p className="text-[11px] text-[var(--fg-muted)]">
            {tabs.length} {tabs.length === 1 ? 'note' : 'notes'}
            {folders.length > 0 ? ` · ${folders.length} ${folders.length === 1 ? 'folder' : 'folders'}` : ''}
          </p>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setCreatingFolder((v) => !v)}
            title="New folder"
            aria-label="Create new folder"
            aria-expanded={creatingFolder}
            className="cursor-pointer inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface)] text-[var(--fg-muted)] transition-colors duration-150 hover:bg-[var(--surface-hover)] hover:text-[var(--fg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onCreateTab}
            title="New note"
            aria-label="Create new note"
            className="cursor-pointer inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface)] text-[var(--fg)] transition-colors duration-150 hover:bg-[var(--surface-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close sidebar"
            className="cursor-pointer inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--fg-muted)] hover:bg-[var(--surface-hover)] md:hidden"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Search Notes */}
      <div className="px-3 pb-2">
        <div className="relative flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 transition-colors duration-150 focus-within:border-[var(--accent)] focus-within:ring-2 focus-within:ring-[var(--accent-soft)]">
          <Search className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" aria-hidden="true" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search notes..."
            aria-label="Search notes"
            className="w-full bg-transparent px-2 py-1.5 text-[12.5px] text-[var(--fg)] placeholder:text-[var(--fg-muted)]/70 focus:outline-none"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
              className="cursor-pointer rounded p-0.5 text-[var(--fg-muted)] hover:text-[var(--fg)]"
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          ) : (
            <kbd
              aria-hidden="true"
              title="Search notes shortcut"
              className="pointer-events-none mr-0.5 shrink-0 rounded border border-[var(--border)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--fg-muted)]"
            >
              {formatShortcutLabel(searchShortcut)}
            </kbd>
          )}
        </div>
      </div>

      {creatingFolder && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitNewFolder();
          }}
          className="mx-3 mb-2 flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] p-1.5"
        >
          <FolderPlus className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" aria-hidden="true" />
          <input
            type="text"
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            placeholder="Folder name (use / for nested)"
            aria-label="New folder name"
            autoFocus
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setCreatingFolder(false);
                setNewFolderName('');
              }
            }}
            className="min-w-0 flex-1 bg-transparent text-[12.5px] text-[var(--fg)] placeholder:text-[var(--fg-muted)]/70 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!normalizeFolder(newFolderName)}
            className="cursor-pointer rounded bg-[var(--accent)] px-2 py-0.5 text-[11px] font-medium text-[var(--on-accent)] disabled:opacity-50"
          >
            Create
          </button>
        </form>
      )}

      {/* Notes List */}
      <p
        className="px-4 pb-1 pt-2 font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-[var(--fg-muted)]"
        aria-hidden="true"
      >
        {isSearching ? 'Results' : 'Notes'}
      </p>
      <div className="flex-1 overflow-y-auto px-2 py-1" role="list" aria-label="Notes">
        {filteredTabs.length === 0 ? (
          <div className="px-3 py-8 text-center">
            <FileText
              className="mx-auto h-6 w-6 text-[var(--fg-muted)]/60"
              aria-hidden="true"
            />
            <p className="mt-2 text-[12.5px] font-medium text-[var(--fg)]">No matching notes</p>
            <p className="mt-0.5 text-[11.5px] text-[var(--fg-muted)]">
              Try a different keyword or clear search.
            </p>
            <button
              type="button"
              onClick={() => onSearchChange('')}
              className="cursor-pointer mt-3 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--fg)] hover:bg-[var(--surface-hover)]"
            >
              Clear search
            </button>
          </div>
        ) : isSearching ? (
          <div className="space-y-0.5">{filteredTabs.map((tab) => renderTabRow(tab))}</div>
        ) : (
          <div className="space-y-1">
            {groupedTabs.root.length > 0 && (
              <div className="space-y-0.5">{groupedTabs.root.map((tab) => renderTabRow(tab))}</div>
            )}

            {folders.map((folder) => {
              const folderTabs = groupedTabs.byFolder.get(folder) ?? [];
              if (folderTabs.length === 0) return null;
              const collapsed = collapsedFolders.has(folder);
              return (
                <div key={folder} className="pt-1">
                  <div
                    onDragOver={(e) => {
                      if (!draggingId) return;
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      if (dragOverFolder !== folder) setDragOverFolder(folder);
                    }}
                    onDragLeave={() => {
                      if (dragOverFolder === folder) setDragOverFolder(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      const sourceId = draggingId ?? e.dataTransfer.getData('text/plain');
                      if (sourceId) onMoveTabToFolder(sourceId, folder);
                      setDraggingId(null);
                      setDragOverId(null);
                      setDragOverFolder(null);
                    }}
                    className={`flex items-center justify-between gap-1 rounded-md px-2 py-1 text-[11.5px] text-[var(--fg-muted)] ${
                      dragOverFolder === folder ? 'ring-2 ring-[var(--accent)]' : ''
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleFolder(folder)}
                      aria-expanded={!collapsed}
                      className="cursor-pointer flex min-w-0 flex-1 items-center gap-1.5 rounded px-0.5 py-0.5 text-left font-medium hover:text-[var(--fg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                    >
                      {collapsed ? (
                        <ChevronRight className="h-3 w-3 shrink-0" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-3 w-3 shrink-0" aria-hidden="true" />
                      )}
                      <Folder className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">{folderDisplayName(folder)}</span>
                      <span className="shrink-0 text-[10.5px] opacity-80">({folderTabs.length})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onCreateTabInFolder(folder)}
                      title={`New note in ${folderDisplayName(folder)}`}
                      aria-label={`Create note in ${folder}`}
                      className="cursor-pointer inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--fg-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]"
                    >
                      <Plus className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </div>
                  {!collapsed && (
                    <div className="mt-0.5 ml-2 space-y-0.5 border-l border-[var(--border)] pl-1.5">
                      {folderTabs.map((tab) => renderTabRow(tab))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Bottom Workspace Controls */}
      <div className="flex items-center justify-between border-t border-[var(--border)] px-2.5 py-2 pb-safe">
        <button
          type="button"
          onClick={() => {
            onCloseMobile();
            onOpenSettings();
          }}
          className="cursor-pointer inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[12px] text-[var(--fg-muted)] transition-colors duration-150 hover:bg-[var(--surface-hover)] hover:text-[var(--fg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          <Settings className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Settings</span>
        </button>

        <button
          type="button"
          onClick={() => {
            onCloseMobile();
            onOpenShortcuts();
          }}
          title="Keyboard shortcuts"
          aria-label="Keyboard shortcuts"
          className="cursor-pointer inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--fg-muted)] transition-colors duration-150 hover:bg-[var(--surface-hover)] hover:text-[var(--fg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          <Keyboard className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Context Menu */}
      {contextMenu && (
        <div
          ref={contextRef}
          role="menu"
          onKeyDown={handleContextMenuKeyDown}
          style={{ left: contextMenu.x, top: contextMenu.y }}
          className="fixed z-50 w-46 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1 shadow-popover"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const tab = tabs.find((t) => t.id === contextMenu.tabId);
              if (tab) startRename(tab);
            }}
            className="cursor-pointer flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[12.5px] text-[var(--fg)] hover:bg-[var(--surface-hover)]"
          >
            <Pencil className="h-3.5 w-3.5 text-[var(--fg-muted)]" aria-hidden="true" />
            <span>Rename</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onDuplicateTab(contextMenu.tabId);
              setContextMenu(null);
            }}
            className="cursor-pointer flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[12.5px] text-[var(--fg)] hover:bg-[var(--surface-hover)]"
          >
            <CopyPlus className="h-3.5 w-3.5 text-[var(--fg-muted)]" aria-hidden="true" />
            <span>Duplicate</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const tab = tabs.find((t) => t.id === contextMenu.tabId);
              setMoveDialog({
                tabId: contextMenu.tabId,
                folder: normalizeFolder(tab?.folder),
                newFolder: '',
              });
              setContextMenu(null);
            }}
            className="cursor-pointer flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[12.5px] text-[var(--fg)] hover:bg-[var(--surface-hover)]"
          >
            <Folder className="h-3.5 w-3.5 text-[var(--fg-muted)]" aria-hidden="true" />
            <span>Move to folder…</span>
          </button>
          <div className="my-1 border-t border-[var(--border)]" />
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onShareTab(contextMenu.tabId);
              setContextMenu(null);
            }}
            className="cursor-pointer flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[12.5px] text-[var(--fg)] hover:bg-[var(--surface-hover)]"
          >
            <Share2 className="h-3.5 w-3.5 text-[var(--fg-muted)]" aria-hidden="true" />
            <span>Share note…</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onExportTab(contextMenu.tabId);
              setContextMenu(null);
            }}
            className="cursor-pointer flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[12.5px] text-[var(--fg)] hover:bg-[var(--surface-hover)]"
          >
            <Download className="h-3.5 w-3.5 text-[var(--fg-muted)]" aria-hidden="true" />
            <span>Export .md</span>
          </button>
          <div className="my-1 border-t border-[var(--border)]" />
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onDeleteTab(contextMenu.tabId);
              setContextMenu(null);
            }}
            className="cursor-pointer flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[12.5px] text-[var(--danger)] hover:bg-[var(--danger-soft)]"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Delete</span>
          </button>
        </div>
      )}

      {/* Move To Folder Dialog */}
      {moveDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-black/35 backdrop-blur-[1px]"
            onClick={() => setMoveDialog(null)}
            aria-hidden="true"
          />
          <form
            role="dialog"
            aria-modal="true"
            aria-label="Move note to folder"
            onSubmit={(e) => {
              e.preventDefault();
              submitMove();
            }}
            className="relative z-10 w-full max-w-xs rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-popover"
          >
            <p className="text-[13px] font-semibold text-[var(--fg)]">Move note</p>
            <label htmlFor="move-folder-select" className="mt-3 block text-[11.5px] text-[var(--fg-muted)]">
              Folder
            </label>
            <select
              id="move-folder-select"
              value={moveDialog.folder}
              onChange={(e) => setMoveDialog((prev) => (prev ? { ...prev, folder: e.target.value } : prev))}
              className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[12.5px] text-[var(--fg)]"
            >
              <option value="">No folder (root)</option>
              {folders.map((folder) => (
                <option key={folder} value={folder}>
                  {folderDisplayName(folder)}
                </option>
              ))}
            </select>
            <label htmlFor="move-folder-new" className="mt-3 block text-[11.5px] text-[var(--fg-muted)]">
              Or create a new folder
            </label>
            <input
              id="move-folder-new"
              type="text"
              value={moveDialog.newFolder}
              onChange={(e) =>
                setMoveDialog((prev) => (prev ? { ...prev, newFolder: e.target.value } : prev))
              }
              placeholder="New folder (use / for nested)"
              className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[12.5px] text-[var(--fg)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setMoveDialog(null)}
                className="cursor-pointer rounded-md border border-[var(--border)] px-3 py-1 text-[12px] font-medium text-[var(--fg)] hover:bg-[var(--surface-hover)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="cursor-pointer rounded-md bg-[var(--accent)] px-3 py-1 text-[12px] font-medium text-[var(--on-accent)] hover:bg-[var(--accent-hover)]"
              >
                Move
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* Desktop Resizable Sidebar */}
      {open && (
        <aside
          aria-label="Workspace notes"
          style={{ width }}
          className="relative hidden h-full shrink-0 border-r border-[var(--border)] md:block print:hidden"
        >
          {sidebarContent}
          <ResizeHandle
            orientation="vertical"
            label="Resize sidebar"
            value={width}
            min={180}
            max={480}
            onStartDrag={onStartResize}
            onStep={onStepResize}
            onReset={onResetResize}
            className="absolute inset-y-0 -right-1 z-10 w-2 cursor-col-resize transition-colors hover:bg-[var(--accent)]/35 focus-visible:bg-[var(--accent)]/50"
          />
        </aside>
      )}

      {/* Mobile Slide-Over Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex md:hidden print:hidden">
          <div
            className="fixed inset-0 bg-black/35 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside
            aria-label="Workspace notes"
            className="relative z-10 h-full w-[86vw] max-w-[320px] border-r border-[var(--border)] shadow-popover pt-safe"
          >
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
}

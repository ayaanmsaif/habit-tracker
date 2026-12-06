import { useCallback, useEffect, useRef, useState } from 'react';
import { EditorContent, Extension, useEditor, type Editor as TipTap, type Range } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { TaskList } from '@tiptap/extension-task-list';
import { TaskItem } from '@tiptap/extension-task-item';
import { Placeholder } from '@tiptap/extensions';
import { Markdown } from '@tiptap/markdown';
import Suggestion, { type SuggestionKeyDownProps, type SuggestionProps } from '@tiptap/suggestion';
import { create } from 'zustand';
import { createPortal } from 'react-dom';
import { Code, Heading1, Heading2, Heading3, List, ListOrdered, ListTodo, Minus, Pilcrow, Quote, type LucideIcon } from 'lucide-react';
import { api } from '../lib/api.ts';
import { useStore } from '../lib/store.ts';
import type { Page } from '../../shared/types.ts';

// ---------- slash commands ----------

interface SlashItem {
  title: string;
  hint: string;
  icon: LucideIcon;
  run: (e: TipTap, range: Range) => void;
}

const SLASH_ITEMS: SlashItem[] = [
  { title: 'Text', hint: 'paragraph p', icon: Pilcrow, run: (e, r) => e.chain().focus().deleteRange(r).setParagraph().run() },
  { title: 'Heading 1', hint: 'h1 title big', icon: Heading1, run: (e, r) => e.chain().focus().deleteRange(r).setHeading({ level: 1 }).run() },
  { title: 'Heading 2', hint: 'h2 subtitle', icon: Heading2, run: (e, r) => e.chain().focus().deleteRange(r).setHeading({ level: 2 }).run() },
  { title: 'Heading 3', hint: 'h3', icon: Heading3, run: (e, r) => e.chain().focus().deleteRange(r).setHeading({ level: 3 }).run() },
  { title: 'To-do list', hint: 'todo task checkbox', icon: ListTodo, run: (e, r) => e.chain().focus().deleteRange(r).toggleTaskList().run() },
  { title: 'Bulleted list', hint: 'ul bullet', icon: List, run: (e, r) => e.chain().focus().deleteRange(r).toggleBulletList().run() },
  { title: 'Numbered list', hint: 'ol ordered number', icon: ListOrdered, run: (e, r) => e.chain().focus().deleteRange(r).toggleOrderedList().run() },
  { title: 'Quote', hint: 'blockquote', icon: Quote, run: (e, r) => e.chain().focus().deleteRange(r).toggleBlockquote().run() },
  { title: 'Code', hint: 'code block pre', icon: Code, run: (e, r) => e.chain().focus().deleteRange(r).toggleCodeBlock().run() },
  { title: 'Divider', hint: 'hr line separator', icon: Minus, run: (e, r) => e.chain().focus().deleteRange(r).setHorizontalRule().run() },
];

interface SlashState {
  open: boolean;
  items: SlashItem[];
  index: number;
  rect: DOMRect | null;
  pick: ((item: SlashItem) => void) | null;
}

const useSlash = create<SlashState>(() => ({ open: false, items: [], index: 0, rect: null, pick: null }));

const SlashCommands = Extension.create({
  name: 'slashCommands',
  addProseMirrorPlugins() {
    return [
      Suggestion<SlashItem, SlashItem>({
        editor: this.editor,
        char: '/',
        startOfLine: false,
        items: ({ query }) => {
          const q = query.toLowerCase();
          return SLASH_ITEMS.filter((i) => i.title.toLowerCase().includes(q) || i.hint.includes(q));
        },
        command: ({ editor, range, props }) => props.run(editor, range),
        render: () => {
          const sync = (p: SuggestionProps<SlashItem, SlashItem>) =>
            useSlash.setState((s) => ({
              open: p.items.length > 0,
              items: p.items,
              index: Math.min(s.index, Math.max(0, p.items.length - 1)),
              rect: p.clientRect?.() ?? null,
              pick: (item) => p.command(item),
            }));
          return {
            onStart: (p) => {
              useSlash.setState({ index: 0 });
              sync(p);
            },
            onUpdate: sync,
            onKeyDown: ({ event }: SuggestionKeyDownProps) => {
              const s = useSlash.getState();
              if (!s.open) return false;
              if (event.key === 'ArrowDown') {
                useSlash.setState({ index: (s.index + 1) % s.items.length });
                return true;
              }
              if (event.key === 'ArrowUp') {
                useSlash.setState({ index: (s.index - 1 + s.items.length) % s.items.length });
                return true;
              }
              if (event.key === 'Enter' || event.key === 'Tab') {
                const item = s.items[s.index];
                if (item) s.pick?.(item);
                return true;
              }
              if (event.key === 'Escape') {
                useSlash.setState({ open: false });
                return true;
              }
              return false;
            },
            onExit: () => useSlash.setState({ open: false, items: [], rect: null, pick: null }),
          };
        },
      }),
    ];
  },
});

function SlashMenu() {
  const { open, items, index, rect, pick } = useSlash();
  if (!open || !rect) return null;
  const below = rect.bottom + 330 < window.innerHeight;
  const style: React.CSSProperties = {
    left: Math.min(rect.left, window.innerWidth - 260),
    ...(below ? { top: rect.bottom + 8 } : { bottom: window.innerHeight - rect.top + 8 }),
  };
  return createPortal(
    <div className="slash-menu glass glass-solid" style={style} role="listbox" aria-label="Insert block">
      {items.map((it, i) => {
        const I = it.icon;
        return (
          <button
            key={it.title}
            type="button"
            className="slash-item"
            role="option"
            aria-selected={i === index}
            data-active={i === index}
            onMouseEnter={() => useSlash.setState({ index: i })}
            onMouseDown={(e) => {
              e.preventDefault();
              pick?.(it);
            }}
          >
            <I />
            {it.title}
          </button>
        );
      })}
    </div>,
    document.body,
  );
}

// ---------- the editor ----------

interface EditorProps {
  initial: string;
  placeholder: string;
  onChange: (markdown: string) => void;
  editorRef?: React.MutableRefObject<TipTap | null>;
  autofocus?: boolean;
}

export function Editor({ initial, placeholder, onChange, editorRef, autofocus }: EditorProps) {
  const changeRef = useRef(onChange);
  changeRef.current = onChange;
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ link: { openOnClick: true, autolink: true } }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Placeholder.configure({ placeholder }),
      Markdown,
      SlashCommands,
    ],
    content: initial,
    contentType: 'markdown',
    autofocus: autofocus ? 'end' : false,
    immediatelyRender: true,
    shouldRerenderOnTransaction: false,
    onUpdate: ({ editor: e }) => changeRef.current(e.getMarkdown()),
  });

  useEffect(() => {
    if (editorRef) editorRef.current = editor;
  }, [editor, editorRef]);

  return (
    <div className="editor">
      <EditorContent editor={editor} />
      <SlashMenu />
    </div>
  );
}

// ---------- a document bound to the server ----------

type DocTarget = { kind: 'daily'; date: string } | { kind: 'page'; id: string };

interface SaverOptions {
  /** Called with exactly what the server now holds after one of our saves. */
  onSaved: (content: string, target: DocTarget) => void;
  /** While true, edits are kept but not sent (a conflict is waiting for the user). */
  paused: () => boolean;
}

export function useDocSaver(target: DocTarget, opts: SaverOptions) {
  const saveJournal = useStore((s) => s.saveJournal);
  const patchPage = useStore((s) => s.patchPage);
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'held'>('idle');
  // The target is captured with the edit, so a save still pending when the document changes goes to the right place.
  const pending = useRef<{ content: string; target: DocTarget } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const key = target.kind === 'daily' ? `d:${target.date}` : `p:${target.id}`;
  const targetRef = useRef(target);
  targetRef.current = target;
  const optsRef = useRef(opts);
  optsRef.current = opts;

  const flush = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const job = pending.current;
    if (job === null) return;
    if (optsRef.current.paused()) {
      setStatus('held');
      return;
    }
    pending.current = null;
    setStatus('saving');
    const t = job.target;
    const ok = t.kind === 'daily' ? await saveJournal(t.date, job.content) : await patchPage(t.id, { content: job.content });
    if (ok) optsRef.current.onSaved(job.content, t);
    setStatus(pending.current === null ? (ok ? 'saved' : 'idle') : 'saving');
  }, [saveJournal, patchPage]);

  const queue = useCallback(
    (content: string) => {
      pending.current = { content, target: targetRef.current };
      setStatus('saving');
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), 650);
    },
    [flush],
  );

  // Save whatever is pending when the document changes or the view closes.
  useEffect(() => {
    const onHide = () => void flush();
    window.addEventListener('pagehide', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      void flush();
    };
  }, [key, flush]);

  return {
    status,
    queue,
    flush,
    isDirty: () => pending.current !== null,
    discard: () => {
      pending.current = null;
      if (timer.current) clearTimeout(timer.current);
      setStatus('idle');
    },
  };
}

/**
 * Loads a journal day or page, keeps it saved, and folds in edits made elsewhere (an agent, another device).
 * An addition at the end is merged into what you're writing; anything else asks which version to keep.
 */
export function DocEditor({ target, placeholder, autofocus }: { target: DocTarget; placeholder: string; autofocus?: boolean }) {
  const key = target.kind === 'daily' ? `daily:${target.date}` : target.id;
  const [doc, setDoc] = useState<{ key: string; content: string; pageId: string | null } | null>(null);
  const [conflict, setConflict] = useState<string | null>(null);
  const editorRef = useRef<TipTap | null>(null);
  /** What the server held the last time we loaded or saved this document. */
  const base = useRef('');
  const conflictRef = useRef<string | null>(null);
  conflictRef.current = conflict;
  const keyRef = useRef(key);
  keyRef.current = key;

  const saver = useDocSaver(target, {
    onSaved: (content, t) => {
      const k = t.kind === 'daily' ? `daily:${t.date}` : t.id;
      if (k === keyRef.current) base.current = content;
    },
    paused: () => conflictRef.current !== null,
  });
  const saverRef = useRef(saver);
  saverRef.current = saver;

  const remote = useStore((s) => s.remotePageEdits);
  const remoteStamp = Math.max(remote[key] ?? 0, doc?.pageId ? (remote[doc.pageId] ?? 0) : 0, remote['*'] ?? 0);
  const seenStamp = useRef(remoteStamp);

  const fetchDoc = useCallback(async () => {
    if (target.kind === 'daily') {
      const p = await api.get<Page | null>(`/api/journal/${target.date}`);
      return { content: p?.content ?? '', pageId: p?.id ?? null };
    }
    const p = await api.get<Page>(`/api/pages/${target.id}`);
    return { content: p.content, pageId: p.id };
  }, [target.kind, target.kind === 'daily' ? target.date : target.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let live = true;
    setDoc(null);
    setConflict(null);
    fetchDoc()
      .then((d) => {
        if (!live) return;
        base.current = d.content;
        setDoc({ key, ...d });
      })
      .catch(() => live && setDoc({ key, content: '', pageId: null }));
    return () => {
      live = false;
    };
  }, [key, fetchDoc]);

  const replaceWith = useCallback((content: string) => {
    editorRef.current?.commands.setContent(content, { contentType: 'markdown', emitUpdate: false });
    base.current = content;
  }, []);

  // Someone else changed this document.
  useEffect(() => {
    if (remoteStamp <= seenStamp.current || !doc) return;
    seenStamp.current = remoteStamp;
    let live = true;
    void fetchDoc().then((d) => {
      if (!live) return;
      setDoc((cur) => (cur && cur.pageId !== d.pageId ? { ...cur, pageId: d.pageId } : cur));
      const theirs = d.content;
      if (theirs === base.current) return;
      const editor = editorRef.current;
      const busy = saverRef.current.isDirty() || Boolean(editor?.isFocused);
      if (!busy) return replaceWith(theirs);
      const head = base.current.trimEnd();
      if (editor && theirs.startsWith(head)) {
        // They added to the end: fold it in below what you're writing, then save both together.
        const added = theirs.slice(head.length).trim();
        base.current = theirs;
        if (added) editor.commands.insertContentAt(editor.state.doc.content.size, added, { contentType: 'markdown' });
        return;
      }
      setConflict(theirs);
    });
    return () => {
      live = false;
    };
  }, [remoteStamp, doc, fetchDoc, replaceWith]);

  if (!doc || doc.key !== key) return <div className="editor" aria-busy="true" style={{ minHeight: 140 }} />;

  return (
    <>
      {conflict !== null && (
        <div className="remote-banner" role="alert">
          <span>This was changed somewhere else while you were writing. Saving is paused.</span>
          <span className="spacer" />
          <button
            className="btn"
            style={{ height: 30 }}
            onClick={() => {
              saver.discard();
              replaceWith(conflict);
              setConflict(null);
            }}
          >
            Use theirs
          </button>
          <button
            className="btn primary"
            style={{ height: 30 }}
            onClick={() => {
              base.current = conflict;
              setConflict(null);
              const md = editorRef.current?.getMarkdown();
              if (md !== undefined) saver.queue(md);
            }}
          >
            Keep mine
          </button>
        </div>
      )}
      <Editor key={key} initial={doc.content} placeholder={placeholder} onChange={saver.queue} editorRef={editorRef} autofocus={autofocus} />
      <SaveState status={saver.status} />
    </>
  );
}

function SaveState({ status }: { status: 'idle' | 'saving' | 'saved' | 'held' }) {
  return (
    <div className="save-state" style={{ padding: '0 14px', minHeight: 20 }} aria-live="polite">
      {status === 'saving' ? 'Saving…' : status === 'saved' ? 'Saved' : status === 'held' ? 'Not saved yet' : ''}
    </div>
  );
}

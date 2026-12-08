import { t, translateError, useLanguage } from "./i18n";
import React, { useEffect, useRef, useState } from "react";
import { DialogButton, Focusable, TextField } from "@decky/ui";
import { WideModal } from "./wide-modal";
import * as xbox from "./rpc";

function messageRows(messages: readonly (xbox.Message & { sender?: string })[], locale: string | undefined) {
  const today = new Date().toDateString();
  let previousDay: string | undefined;
  return messages.map(message => {
    if (!message.timestamp) return { message };
    const date = new Date(message.timestamp);
    if (!Number.isFinite(date.getTime())) return { message };
    const day = date.toDateString();
    const dayLabel = day === previousDay ? undefined
      : day === today ? t("Recently") : date.toLocaleDateString(locale, { dateStyle: "long" });
    previousDay = day;
    return { message, dayLabel, time: date.toLocaleTimeString(locale) };
  });
}

function scrollHistory(element: HTMLDivElement | null, event: {
  detail?: number | { button?: number };
  key?: string;
  target?: EventTarget | null;
  preventDefault(): void;
  stopPropagation(): void;
}) {
  if (!element || (event.target instanceof Node && event.target !== element && element.contains(event.target))) return;
  const button = typeof event.detail === "object" ? event.detail?.button : undefined;
  const direction = button ?? (event.key === "ArrowUp" ? 9 : event.key === "ArrowDown" ? 10 : undefined);
  if (direction !== 9 && direction !== 10) return;
  const limit = Math.max(0, element.scrollHeight - element.clientHeight);
  const top = Math.max(0, Math.min(limit, element.scrollTop));
  if ((direction === 9 && top <= 1) || (direction === 10 && top >= limit - 1)) return;
  const step = Math.max(48, element.clientHeight * 0.65);
  element.scrollTop = Math.max(0, Math.min(limit, top + (direction === 9 ? -step : step)));
  event.preventDefault();
  event.stopPropagation();
}

export function Conversation({ player, account, closeModal, onSent }: {
  player: xbox.Player;
  account: string;
  closeModal?: () => void;
  onSent(message: xbox.Message): void;
}) {
  const [messages, setMessages] = useState<xbox.Message[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const active = useRef(true);

  async function refresh() {
    const items = await xbox.conversation(account, player.xuid);
    if (active.current) setMessages(items);
    return items;
  }

  async function run(task: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try { await task(); }
    catch (failure) {
      if (active.current) setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      pending.current = false;
      if (active.current) setBusy(false);
    }
  }

  useEffect(() => {
    active.current = true;
    void run(async () => { await refresh(); });
    return () => { active.current = false; };
  }, []);

  return <ChatWindow title={player.gamertag} closeModal={closeModal} messages={messages} draft={draft}
    setDraft={setDraft} busy={busy} error={error}
    onRefresh={() => void run(async () => { await refresh(); })}
    onSend={() => void run(async () => {
      await xbox.sendMessage(account, player.xuid, draft);
      if (active.current) setDraft("");
      const timestamp = new Date().toISOString();
      const sent = { id: `sent-${timestamp}`, mine: true, text: draft, hidden: false, timestamp };
      onSent(sent);
      if (active.current) setMessages(current => [...current, sent]);
    })} />;
}

export function ChatWindow({ title, closeModal, messages, draft, setDraft, busy, error, empty = t("No messages to show."), onRefresh, onSend, sendDisabled, sendLabel = t("Send message") }: {
  title: string;
  closeModal?: () => void;
  messages: readonly (xbox.Message & { sender?: string })[];
  draft: string;
  setDraft(value: string): void;
  busy?: boolean;
  error?: string;
  empty?: string;
  onRefresh?: () => void;
  onSend(): void;
  sendDisabled?: boolean;
  sendLabel?: string;
}) {
  const language = useLanguage();
  const locale = language === "en" ? undefined : language;
  const [, updateDay] = useState(0);
  const history = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (history.current) history.current.scrollTop = history.current.scrollHeight;
  }, [messages]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    function scheduleMidnight() {
      const now = new Date();
      const midnight = new Date(now);
      midnight.setHours(24, 0, 0, 0);
      timer = setTimeout(() => {
        updateDay(day => day + 1);
        scheduleMidnight();
      }, midnight.getTime() - now.getTime());
    }
    scheduleMidnight();
    return () => clearTimeout(timer);
  }, []);

  return <WideModal closeModal={closeModal}>
    <Focusable flow-children="column" style={{ width: "100%", minWidth: 0, boxSizing: "border-box", height: "min(510px, 70vh)", display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <h2 style={{ margin: 0 }}>{title}</h2>
        {onRefresh && <ChatIcon label={t("Refresh conversation")} disabled={busy} onClick={onRefresh}>
          <path d="M20 9a8 8 0 0 0-14-3L3 9m0-5v5h5m-4 6a8 8 0 0 0 14 3l3-3m0 5v-5h-5" />
        </ChatIcon>}
      </div>
      <Focusable ref={history} role="log" aria-label={t("Conversation")} tabIndex={0}
        {...{ focusableIfEmpty: true, focusClassName: "nexus-social-history-focused" }} actionDescriptionMap={{ 9: t("Scroll up"), 10: t("Scroll down") }}
        onGamepadDirection={event => scrollHistory(history.current, event)}
        onKeyDown={event => scrollHistory(history.current, event)}
        style={{ flex: "1 1 auto", minHeight: 0, overflowY: "auto", overscrollBehavior: "contain", padding: 6 }}>
        {!messages.length && <p>{busy ? t("Loading conversation…") : empty}</p>}
        <style>{`
          .nexus-social-history-focused { outline: 2px solid #66c0f4; outline-offset: -2px; border-radius: 4px; }
          .nexus-social-day-divider {
            display: grid;
            grid-template-columns: minmax(0, 1fr) minmax(0, auto) minmax(0, 1fr);
            align-items: center;
            gap: 10px;
            margin: 4px 0 8px;
            color: #c3cad1;
            font-size: 12px;
            text-align: center;
            overflow-wrap: anywhere;
          }
          .nexus-social-day-divider::before, .nexus-social-day-divider::after {
            content: "";
            border-top: 1px solid #535b64;
          }
        `}</style>
        {messageRows(messages, locale).map(({ message, dayLabel, time }) => <React.Fragment key={message.id}>
          {dayLabel && <div className="nexus-social-day-divider"><span>{dayLabel}</span></div>}
          <div style={{
            display: "flex", flexDirection: "column", alignItems: message.mine ? "flex-end" : "flex-start", marginBottom: 8,
          }}>
            {!message.mine && message.sender && <small style={{ color: "#c3cad1" }}>{message.sender}</small>}
            <div aria-label={message.mine ? t("You") : message.sender ?? title} style={{
              maxWidth: "85%", padding: "7px 11px", color: "#fff",
              background: message.mine ? "#286c36" : "#353b42",
              borderRadius: message.mine ? "13px 13px 3px 13px" : "13px 13px 13px 3px",
              overflowWrap: "anywhere", whiteSpace: "pre-wrap",
            }}>{message.hidden ? t("Message unavailable") : message.text}</div>
            {time && <small style={{ color: "#c3cad1" }}>{time}</small>}
          </div>
        </React.Fragment>)}
      </Focusable>
      {error && <div role="alert">{translateError(error)}</div>}
      <TextField label={t("Message")} value={draft} inlineControls={
        <ChatIcon label={sendLabel} disabled={busy || sendDisabled || !draft.trim()} onClick={onSend} inline>
          <path d="m3 4 18 8-18 8 3-8-3-8Zm3 8h15" />
        </ChatIcon>
      }
        onChange={event => setDraft([...event.currentTarget.value].slice(0, 256).join(""))} />
    </Focusable>
  </WideModal>;
}

function ChatIcon({ label, disabled, onClick, inline, children }: {
  label: string; disabled?: boolean; onClick(): void; inline?: boolean; children: React.ReactNode;
}) {
  return <DialogButton aria-label={label} onOKActionDescription={label} disabled={disabled} onClick={onClick}
    style={{ width: 32, minWidth: 32, height: 32, padding: 0, marginInline: inline ? 4 : undefined,
      display: "grid", placeItems: "center" }}>
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <title>{label}</title>
      {children}
    </svg>
  </DialogButton>;
}

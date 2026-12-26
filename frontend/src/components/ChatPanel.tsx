"use client";

import { useEffect, useRef, useState } from "react";
import {
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CloudRain,
  CloudSun,
  History,
  Loader2,
  Mic,
  MicOff,
  Package,
  RotateCcw,
  Send,
  ShieldAlert,
  Sparkles,
  Sun,
  ThermometerSnowflake,
  User,
  Volume2,
  VolumeX,
  Wrench,
} from "lucide-react";
import type {
  ChatMessage,
  ContextSuggestions,
  ToolTraceEntry,
  UserPreferences,
  UserProfile,
} from "@/lib/types";

interface Props {
  user: UserProfile;
  messages: ChatMessage[];
  sending: boolean;
  preferences: UserPreferences | null;
  suggestions: ContextSuggestions | null;
  onSend: (text: string) => void;
  onClear: () => void;
  onQuickAddDish?: (dishId: string) => void;
}

type SpeechRecInstance = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
};

type WindowWithSpeech = Window & {
  SpeechRecognition?: new () => SpeechRecInstance;
  webkitSpeechRecognition?: new () => SpeechRecInstance;
};

function stripForSpeech(text: string): string {
  return text
    .replace(/\*\*/g, "")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/₹/g, "rupees ")
    .replace(/[#>*_]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function WeatherIcon({ condition }: { condition: string }) {
  if (condition === "rainy") return <CloudRain className="w-3.5 h-3.5 text-blue-500" />;
  if (condition === "hot") return <Sun className="w-3.5 h-3.5 text-amber-500" />;
  if (condition === "cool") return <ThermometerSnowflake className="w-3.5 h-3.5 text-cyan-600" />;
  return <CloudSun className="w-3.5 h-3.5 text-twiggy-500" />;
}

function renderFormattedText(content: string) {
  const lines = content.split("\n");
  return lines.map((line, i) => {
    const trimmed = line.trim();
    const isBullet = /^[-*•]\s+/.test(trimmed);
    const body = isBullet ? trimmed.replace(/^[-*•]\s+/, "") : line;

    const parts = body.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((seg, idx) => {
      if (seg.startsWith("**") && seg.endsWith("**")) {
        return (
          <strong key={idx} className="font-semibold text-slate-900">
            {seg.slice(2, -2)}
          </strong>
        );
      }
      if (seg.startsWith("`") && seg.endsWith("`")) {
        return (
          <code key={idx} className="bg-slate-100 text-slate-800 px-1 py-0.5 rounded text-[12px] font-mono">
            {seg.slice(1, -1)}
          </code>
        );
      }
      return seg;
    });

    if (isBullet) {
      return (
        <li key={i} className="ml-4 list-disc my-0.5">
          {parts}
        </li>
      );
    }
    if (!trimmed) {
      return <div key={i} className="h-1.5" />;
    }
    return (
      <p key={i} className="my-0.5 leading-relaxed">
        {parts}
      </p>
    );
  });
}

function ToolTraceCard({ entry }: { entry: ToolTraceEntry }) {
  const [open, setOpen] = useState(false);
  const blocked = entry.ok === false;

  return (
    <div
      className={`rounded-xl border text-xs overflow-hidden transition ${
        entry.pending
          ? "border-orange-200 bg-orange-50/60"
          : blocked
          ? "border-red-200 bg-red-50/60"
          : "border-emerald-200/80 bg-emerald-50/40"
      }`}
    >
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full px-3 py-1.5 flex items-center justify-between gap-2 hover:bg-black/[0.02]"
      >
        <div className="flex items-center gap-2 min-w-0">
          {entry.pending ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-twiggy-600 shrink-0" />
          ) : blocked ? (
            <ShieldAlert className="w-3.5 h-3.5 text-red-600 shrink-0" />
          ) : (
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
          )}
          <Wrench className="w-3 h-3 text-slate-400 shrink-0" />
          <span className="font-mono font-semibold text-slate-800 truncate">{entry.tool}</span>
          <span className="text-slate-500 truncate hidden sm:inline">
            {Object.keys(entry.args || {}).length > 0 ? JSON.stringify(entry.args) : "()"}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {entry.duration_ms !== undefined && (
            <span className="text-[10px] text-slate-500 font-mono">{entry.duration_ms}ms</span>
          )}
          {blocked && <span className="text-[10px] font-semibold text-red-700">BLOCKED</span>}
          {open ? (
            <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
          )}
        </div>
      </button>
      {open && (
        <div className="border-t border-black/5 bg-white/80 p-2.5 space-y-1.5 font-mono text-[11px] overflow-x-auto">
          <div>
            <span className="text-slate-400">args: </span>
            <pre className="inline whitespace-pre-wrap break-all text-slate-700">
              {JSON.stringify(entry.args, null, 2)}
            </pre>
          </div>
          {entry.result && (
            <div>
              <span className="text-slate-400">result: </span>
              <pre className="whitespace-pre-wrap break-all text-slate-700 max-h-48 overflow-y-auto scrollbar-thin mt-1">
                {JSON.stringify(entry.result, null, 2)}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function ChatPanel({
  user,
  messages,
  sending,
  preferences,
  suggestions,
  onSend,
  onClear,
  onQuickAddDish,
}: Props) {
  const [input, setInput] = useState("");
  const [voiceLang, setVoiceLang] = useState<"en-IN" | "hi-IN">("en-IN");
  const [listening, setListening] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [voiceHint, setVoiceHint] = useState<string | null>(null);
  const [showSuggestionsBar, setShowSuggestionsBar] = useState(true);

  const endRef = useRef<HTMLDivElement | null>(null);
  const recRef = useRef<SpeechRecInstance | null>(null);
  const lastSpokenIdRef = useRef<string | number | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  // Speak newly completed assistant replies when Auto-Speak is turned on.
  useEffect(() => {
    if (!autoSpeak || typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const latest = messages[messages.length - 1];
    if (!latest || latest.role !== "assistant" || latest.streaming || !latest.content) return;
    if (lastSpokenIdRef.current === latest.id) return;
    lastSpokenIdRef.current = latest.id;
    speakText(latest.content);
  }, [messages, autoSpeak, voiceLang]);

  const speakText = (raw: string) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      setVoiceHint("Text-to-speech is not supported in this browser.");
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(stripForSpeech(raw).slice(0, 500));
    utter.lang = voiceLang;
    utter.rate = 1.02;
    window.speechSynthesis.speak(utter);
  };

  const toggleMic = () => {
    if (typeof window === "undefined") return;
    setVoiceHint(null);
    if (listening) {
      recRef.current?.stop();
      setListening(false);
      return;
    }
    const w = window as WindowWithSpeech;
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) {
      setVoiceHint("Voice input requires Chrome/Edge (Web Speech API unavailable in this browser).");
      return;
    }
    const rec = new Ctor();
    rec.lang = voiceLang;
    rec.interimResults = false;
    rec.continuous = false;
    rec.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript?.trim();
      if (transcript) {
        setInput(transcript);
        setVoiceHint(`Heard: "${transcript}"`);
        onSend(transcript);
        setInput("");
      }
    };
    rec.onerror = (ev) => {
      setVoiceHint(`Mic error: ${ev.error || "permission denied"}`);
      setListening(false);
    };
    rec.onend = () => setListening(false);
    recRef.current = rec;
    setListening(true);
    rec.start();
  };

  const starters = [
    `Order something spicy under ₹300 that arrives in 30 minutes`,
    `Bhai kuch spicy veg 300 ke andar bhejo, 30 min mein`,
    `Order 10 paneer biryanis for the office`,
    user.allergens.includes("shellfish")
      ? "I want prawn curry"
      : user.diet === "jain"
      ? "Get me a light Jain lunch"
      : "What should I eat right now?",
  ];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || sending) return;
    setInput("");
    onSend(trimmed);
  };

  return (
    <div className="flex flex-col h-full bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden">
      {/* Header */}
      <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between gap-2 bg-slate-50/50">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-twiggy-500 text-white flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-slate-900 leading-tight">Genie AI · Voice & Hinglish</h2>
            <p className="text-[11px] text-slate-500 truncate">
              Guardrails: <span className="font-semibold text-slate-700">{user.diet}</span>
              {user.allergens.length > 0 ? ` · blocks ${user.allergens.join(", ")}` : " · no allergen blocks"}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setVoiceLang((l) => (l === "en-IN" ? "hi-IN" : "en-IN"))}
            className="text-[10px] font-bold px-2 py-1 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            title="Switch voice recognition language (English India / Hindi India)"
          >
            {voiceLang === "en-IN" ? "EN-IN" : "HI-IN"}
          </button>
          <button
            type="button"
            onClick={() => {
              if (autoSpeak && typeof window !== "undefined" && "speechSynthesis" in window) {
                window.speechSynthesis.cancel();
              }
              setAutoSpeak((v) => !v);
            }}
            className={`p-1.5 rounded-lg border transition ${
              autoSpeak
                ? "border-twiggy-300 bg-twiggy-50 text-twiggy-700"
                : "border-slate-200 bg-white text-slate-400 hover:text-slate-700"
            }`}
            title={autoSpeak ? "Auto-speak replies ON" : "Auto-speak replies OFF"}
          >
            {autoSpeak ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={onClear}
            disabled={sending || messages.length === 0}
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800 px-2 py-1.5 rounded-lg hover:bg-slate-100 transition disabled:opacity-40"
            title="Start new conversation"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">New</span>
          </button>
        </div>
      </div>

      {/* G2 Preference Memory + Live Weather/Time strip */}
      {(preferences?.usual_summary || suggestions) && showSuggestionsBar && (
        <div className="px-3.5 py-2 border-b border-slate-100 bg-gradient-to-r from-orange-50/70 via-amber-50/40 to-white space-y-1.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            {suggestions && (
              <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-700">
                <WeatherIcon condition={suggestions.weather_condition} />
                <span className="font-semibold">{suggestions.local_time_ist}</span>
                <span>·</span>
                <span>
                  {suggestions.temperature_c !== null && suggestions.temperature_c !== undefined
                    ? `${suggestions.temperature_c}°C `
                    : ""}
                  {suggestions.weather_label}
                </span>
                <span className="text-[9px] uppercase font-bold px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-500">
                  {suggestions.weather_source === "live_open_meteo" ? "Live" : "Seasonal"}
                </span>
              </div>
            )}
            <button
              type="button"
              onClick={() => setShowSuggestionsBar(false)}
              className="text-[10px] text-slate-400 hover:text-slate-600"
            >
              Hide
            </button>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-thin pb-0.5">
            {preferences?.usual_summary && (
              <button
                type="button"
                disabled={sending}
                onClick={() =>
                  onSend(
                    `Order my usual: ${preferences.favorite_dishes[0]?.dish_name || "same as last time"}`
                  )
                }
                className="shrink-0 inline-flex items-center gap-1.5 text-[11px] font-semibold bg-twiggy-500 hover:bg-twiggy-600 text-white px-2.5 py-1 rounded-full transition"
              >
                <History className="w-3 h-3" />
                Usual: {preferences.favorite_dishes[0]?.dish_name}
              </button>
            )}
            {suggestions?.suggestions.slice(0, 3).map((s) => (
              <button
                key={s.dish_id}
                type="button"
                disabled={sending}
                onClick={() =>
                  onQuickAddDish
                    ? onQuickAddDish(s.dish_id)
                    : onSend(`Add ${s.dish_name} from ${s.restaurant_name} to my cart`)
                }
                className="shrink-0 inline-flex items-center gap-1.5 text-[11px] font-medium bg-white hover:bg-twiggy-50 border border-slate-200 hover:border-twiggy-200 text-slate-700 px-2.5 py-1 rounded-full transition"
                title={`${s.reason} · ${s.restaurant_name} · ~${s.estimated_eta_minutes}m`}
              >
                <span className="font-semibold">{s.dish_name}</span>
                <span className="text-slate-500">₹{s.price}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Message stream */}
      <div className="flex-1 overflow-y-auto scrollbar-thin px-4 py-4 space-y-4">
        {messages.length === 0 && (
          <div className="h-full flex flex-col justify-center items-center text-center px-4 py-6">
            <div className="w-12 h-12 rounded-2xl bg-twiggy-50 border border-twiggy-100 text-twiggy-600 flex items-center justify-center mb-3">
              <Bot className="w-6 h-6" />
            </div>
            <h3 className="text-base font-bold text-slate-900">What are you craving in {user.city}?</h3>
            <p className="text-sm text-slate-500 mt-1 max-w-md">
              Type or tap the mic in English or Hinglish. Genie uses the same MCP tools, remembers your
              usual orders, checks live weather, and always asks &quot;yes&quot; before ordering.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2 max-w-xl">
              {starters.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => onSend(s)}
                  className="text-xs font-medium bg-slate-50 hover:bg-twiggy-50 hover:border-twiggy-200 hover:text-twiggy-700 text-slate-700 border border-slate-200 px-3 py-2 rounded-xl transition text-left"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((msg) => {
          // G3: Live order tracking update pushed directly into the chat thread via SSE.
          if (msg.role === "system_order" && msg.order_event) {
            const ord = msg.order_event;
            return (
              <div key={msg.id} className="flex justify-center">
                <div className="w-full max-w-md rounded-2xl border border-twiggy-200 bg-orange-50/70 px-3.5 py-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-bold text-twiggy-700">
                      <Package className="w-3.5 h-3.5" />
                      Live Update · {ord.id}
                    </span>
                    <span className="font-bold px-2 py-0.5 rounded-full bg-white border border-twiggy-200 text-slate-800">
                      {ord.status.replace(/_/g, " ")}
                    </span>
                  </div>
                  <p className="text-slate-600 mt-1">{msg.content}</p>
                  {ord.status !== "CANCELLED" && (
                    <div className="mt-2 flex gap-1">
                      {ord.lifecycle.map((st, idx) => (
                        <div
                          key={st}
                          className={`h-1 flex-1 rounded-full ${
                            idx <= ord.current_step_index ? "bg-twiggy-500" : "bg-orange-200/70"
                          }`}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          }

          const isUser = msg.role === "user";
          return (
            <div key={msg.id} className={`flex gap-2.5 ${isUser ? "justify-end" : "justify-start"}`}>
              {!isUser && (
                <div className="w-7 h-7 rounded-lg bg-twiggy-500 text-white flex items-center justify-center shrink-0 mt-0.5">
                  <Bot className="w-4 h-4" />
                </div>
              )}

              <div className={`max-w-[85%] space-y-2 ${isUser ? "items-end flex flex-col" : ""}`}>
                {!isUser && msg.tool_trace && msg.tool_trace.length > 0 && (
                  <div className="space-y-1.5 w-full">
                    {msg.tool_trace.map((entry, idx) => (
                      <ToolTraceCard key={`${msg.id}-t-${idx}`} entry={entry} />
                    ))}
                  </div>
                )}

                {(msg.content || msg.streaming) && (
                  <div
                    className={`rounded-2xl px-3.5 py-2.5 text-sm ${
                      isUser
                        ? "bg-slate-900 text-white rounded-br-md"
                        : "bg-slate-50 border border-slate-200/80 text-slate-800 rounded-bl-md"
                    }`}
                  >
                    {msg.content ? (
                      <div>
                        {isUser ? msg.content : renderFormattedText(msg.content)}
                        {!isUser && !msg.streaming && (
                          <button
                            type="button"
                            onClick={() => speakText(msg.content)}
                            className="mt-1.5 inline-flex items-center gap-1 text-[10px] font-medium text-slate-400 hover:text-twiggy-600 transition"
                            title="Read aloud"
                          >
                            <Volume2 className="w-3 h-3" />
                            Listen
                          </button>
                        )}
                      </div>
                    ) : (
                      <span className="inline-flex items-center gap-2 text-xs text-slate-500">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-twiggy-500" />
                        Thinking...
                      </span>
                    )}
                  </div>
                )}
              </div>

              {isUser && (
                <div className="w-7 h-7 rounded-lg bg-slate-200 text-slate-700 flex items-center justify-center shrink-0 mt-0.5">
                  <User className="w-4 h-4" />
                </div>
              )}
            </div>
          );
        })}
        <div ref={endRef} />
      </div>

      {/* Composer with Voice Mic */}
      <form onSubmit={handleSubmit} className="p-3 border-t border-slate-100 bg-white space-y-1.5">
        {voiceHint && <p className="text-[11px] text-slate-500 px-1 truncate">{voiceHint}</p>}
        <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50/70 px-3 py-2 focus-within:border-twiggy-500 focus-within:ring-2 focus-within:ring-twiggy-500/20 transition">
          <button
            type="button"
            onClick={toggleMic}
            disabled={sending}
            className={`inline-flex items-center justify-center w-9 h-9 rounded-xl transition shrink-0 ${
              listening
                ? "bg-red-500 text-white animate-pulse"
                : "bg-white border border-slate-200 text-slate-600 hover:text-twiggy-600 hover:border-twiggy-300"
            }`}
            title={listening ? "Stop listening" : `Voice order (${voiceLang})`}
            aria-label={listening ? "Stop listening" : "Start voice input"}
          >
            {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              listening
                ? `Listening (${voiceLang})... speak your order`
                : 'English or Hinglish: "bhai paneer biryani bhejo" or "make it two"'
            }
            disabled={sending}
            className="flex-1 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-twiggy-500 hover:bg-twiggy-600 text-white transition disabled:opacity-40 shrink-0"
            aria-label="Send message"
          >
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          </button>
        </div>
      </form>
    </div>
  );
}

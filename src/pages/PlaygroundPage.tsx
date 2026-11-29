import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Send, Plus, Copy, Check, Code, ChevronDown, Zap,
  Trash2, X, Loader2, AlertCircle, StopCircle
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { useGroq } from '../context/GroqContext';
import { streamChatCompletion, ChatMessage } from '../lib/groq';

interface UIMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
  metrics?: { speed: number; ttft: number; promptTokens: number; completionTokens: number; totalTime: number };
}

interface PlaygroundPageProps {
  initialModel?: string;
}

export const PlaygroundPage: React.FC<PlaygroundPageProps> = ({ initialModel }) => {
  const { apiKey, models, modelsLoading } = useGroq();
  const [activeSubTab, setActiveSubTab] = useState<'chat' | 'studio'>('chat');
  const [model, setModel] = useState(initialModel || '');
  const [systemPrompt, setSystemPrompt] = useState('');
  const [userPrompt, setUserPrompt] = useState('');
  const [showCode, setShowCode] = useState(false);
  const [codeLang, setCodeLang] = useState<'python' | 'curl' | 'js'>('python');
  const [copiedCode, setCopiedCode] = useState(false);
  const [temperature, setTemperature] = useState(1);
  const [maxTokens, setMaxTokens] = useState(4096);
  const [messages, setMessages] = useState<UIMessage[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (models.length > 0 && !model) {
      const defaultM = models.find(m => m.id.includes('llama-3.3-70b'))?.id || models[0].id;
      setModel(initialModel || defaultM);
    }
  }, [models, model, initialModel]);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const handleSend = async () => {
    if (!userPrompt.trim() || isLoading) return;
    if (!apiKey) {
      setError('Please set your Groq API Key first.');
      return;
    }

    const newMsg: UIMessage = { role: 'user', content: userPrompt };
    const updated = [...messages, newMsg];
    setMessages(updated);
    setUserPrompt('');
    setError(null);
    setIsLoading(true);

    const apiMessages: ChatMessage[] = [];
    if (systemPrompt.trim()) {
      apiMessages.push({ role: 'system', content: systemPrompt });
    }
    updated.forEach(m => {
      apiMessages.push({ role: m.role, content: m.content });
    });

    const assistantMsg: UIMessage = { role: 'assistant', content: '' };
    setMessages(prev => [...prev, assistantMsg]);

    const startTime = Date.now();
    let ttft: number | undefined;
    let fullContent = '';

    abortRef.current = new AbortController();

    try {
      await streamChatCompletion(
        apiKey,
        model,
        apiMessages,
        temperature,
        maxTokens,
        (chunk) => {
          if (!ttft) ttft = Date.now() - startTime;
          fullContent += chunk;
          setMessages(prev => {
            const copy = [...prev];
            const last = copy[copy.length - 1];
            if (last?.role === 'assistant') {
              copy[copy.length - 1] = { ...last, content: fullContent };
            }
            return copy;
          });
        },
        abortRef.current.signal
      );

      const totalTime = (Date.now() - startTime) / 1000;
      const completionTokens = Math.ceil(fullContent.length / 4);
      const promptTokens = Math.ceil(apiMessages.reduce((a, b) => a + b.content.length, 0) / 4);
      const speed = totalTime > 0 ? completionTokens / totalTime : 0;

      setMessages(prev => {
        const copy = [...prev];
        const last = copy[copy.length - 1];
        if (last?.role === 'assistant') {
          copy[copy.length - 1] = {
            ...last,
            metrics: { speed, ttft: ttft || 0, promptTokens, completionTokens, totalTime }
          };
        }
        return copy;
      });

      confetti({ particleCount: 40, spread: 60, origin: { y: 0.8 } });
    } catch (err: any) {
      if (err.name !== 'AbortError') {
        setError(err.message || 'An error occurred during completion.');
      }
    } finally {
      setIsLoading(false);
      abortRef.current = null;
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
    setIsLoading(false);
  };

  const handleClear = () => {
    setMessages([]);
    setError(null);
  };

  const handleCopyCode = (code: string) => {
    navigator.clipboard.writeText(code);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const getCodeSnippet = () => {
    const lastUserMsg = userPrompt || [...messages].reverse().find((m: UIMessage) => m.role === 'user')?.content || 'Hello!';
    if (codeLang === 'python') {
      return `import os
from groq import Groq

client = Groq(
    api_key=os.environ.get("GROQ_API_KEY"),
)

chat_completion = client.chat.completions.create(
    messages=[
${systemPrompt ? `        {"role": "system", "content": "${systemPrompt}"},\n` : ''}        {"role": "user", "content": "${lastUserMsg}"}
    ],
    model="${model}",
    temperature=${temperature},
    max_tokens=${maxTokens},
)

print(chat_completion.choices[0].message.content)`;
    } else if (codeLang === 'curl') {
      return `curl -X POST "https://api.groq.com/openai/v1/chat/completions" \\
  -H "Authorization: Bearer $GROQ_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "${model}",
    "messages": [
${systemPrompt ? `      {"role": "system", "content": "${systemPrompt}"},\n` : ''}      {"role": "user", "content": "${lastUserMsg}"}
    ],
    "temperature": ${temperature},
    "max_tokens": ${maxTokens}
  }'`;
    } else {
      return `import Groq from 'groq-sdk';

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });

async function main() {
  const completion = await groq.chat.completions.create({
    messages: [
${systemPrompt ? `      { role: 'system', content: '${systemPrompt}' },\n` : ''}      { role: 'user', content: '${lastUserMsg}' }
    ],
    model: '${model}',
    temperature: ${temperature},
    max_tokens: ${maxTokens},
  });

  console.log(completion.choices[0]?.message?.content);
}

main();`;
    }
  };

  return (
    <div className="flex h-[calc(100vh-56px)] bg-[#0d0d0d] text-white overflow-hidden">
      {/* Sidebar Controls */}
      <div className="w-80 border-r border-[#262626] bg-[#121212] flex flex-col h-full overflow-y-auto">
        <div className="p-4 border-b border-[#262626]">
          <h2 className="text-sm font-semibold text-gray-400 uppercase tracking-wider mb-3">System Prompt</h2>
          <textarea
            value={systemPrompt}
            onChange={(e) => setSystemPrompt(e.target.value)}
            placeholder="You are a helpful assistant..."
            className="w-full h-28 bg-[#1a1a1a] border border-[#333] rounded-lg p-3 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-[#f55036] resize-none"
          />
        </div>

        <div className="p-4 border-b border-[#262626] space-y-4">
          <div>
            <label className="text-xs font-semibold text-gray-400 uppercase tracking-wider block mb-2">Model</label>
            <select
              value={model}
              onChange={(e) => setModel(e.target.value)}
              className="w-full bg-[#1a1a1a] border border-[#333] rounded-lg p-2.5 text-sm text-white focus:outline-none focus:border-[#f55036]"
            >
              {models.map(m => (
                <option key={m.id} value={m.id}>{m.id}</option>
              ))}
            </select>
          </div>

          <div>
            <div className="flex justify-between items-center mb-1">
              <label className="text-xs font-semibold text-gray-400 uppercase tracking-wider">Temperature</label>
              <span className="text-xs text-gray-400 font-mono">{temperature}</span>
            </div>
            <input
              type="range"
              min="0"
              max="2"
              step="0.1"
              value={temperature}
              onChange={(e) => setTemperature(parseFloat(e.target.value))}
              className="w-full accent-[#f55036]"
            />
          </div>

          <div>
            <div className="flex justify-between items-center mb-1">
              <label className="text-xs font-semibold text-gray-400 uppercase tracking-wider">Max Tokens</label>
              <span className="text-xs text-gray-400 font-mono">{maxTokens}</span>
            </div>
            <input
              type="range"
              min="1"
              max="8192"
              step="1"
              value={maxTokens}
              onChange={(e) => setMaxTokens(parseInt(e.target.value))}
              className="w-full accent-[#f55036]"
            />
          </div>
        </div>

        <div className="p-4 mt-auto border-t border-[#262626] flex items-center justify-between">
          <button
            onClick={() => setShowCode(!showCode)}
            className="flex items-center gap-2 text-xs font-medium text-gray-400 hover:text-white transition-colors"
          >
            <Code className="w-4 h-4" />
            {showCode ? 'Hide Code' : 'View Code'}
          </button>
          <button
            onClick={handleClear}
            className="flex items-center gap-2 text-xs font-medium text-gray-400 hover:text-red-400 transition-colors"
          >
            <Trash2 className="w-4 h-4" />
            Clear Chat
          </button>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 flex flex-col h-full bg-[#0d0d0d]">
        {showCode ? (
          <div className="flex-1 p-6 overflow-y-auto">
            <div className="flex justify-between items-center mb-4">
              <div className="flex gap-2 bg-[#1a1a1a] p-1 rounded-lg border border-[#333]">
                <button
                  onClick={() => setCodeLang('python')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${codeLang === 'python' ? 'bg-[#f55036] text-white' : 'text-gray-400 hover:text-white'}`}
                >
                  Python
                </button>
                <button
                  onClick={() => setCodeLang('curl')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${codeLang === 'curl' ? 'bg-[#f55036] text-white' : 'text-gray-400 hover:text-white'}`}
                >
                  cURL
                </button>
                <button
                  onClick={() => setCodeLang('js')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${codeLang === 'js' ? 'bg-[#f55036] text-white' : 'text-gray-400 hover:text-white'}`}
                >
                  JavaScript
                </button>
              </div>
              <button
                onClick={() => handleCopyCode(getCodeSnippet())}
                className="flex items-center gap-2 px-3 py-1.5 text-xs font-medium bg-[#1a1a1a] border border-[#333] hover:border-[#444] rounded-lg text-gray-300 hover:text-white transition-colors"
              >
                {copiedCode ? <Check className="w-3.5 h-3.5 text-green-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedCode ? 'Copied!' : 'Copy Code'}
              </button>
            </div>
            <pre className="bg-[#141414] border border-[#262626] rounded-xl p-4 text-sm font-mono text-gray-300 overflow-x-auto">
              <code>{getCodeSnippet()}</code>
            </pre>
          </div>
        ) : (
          <>
            {/* Messages Area */}
            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              {messages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center text-gray-500 space-y-3">
                  <Zap className="w-10 h-10 text-gray-600 mb-1" />
                  <p className="text-base font-medium text-gray-400">Playground Ready</p>
                  <p className="text-xs max-w-sm">Enter a prompt below to start testing models with Groq's ultra-fast inference speed.</p>
                </div>
              ) : (
                messages.map((m, idx) => (
                  <div
                    key={idx}
                    className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
                  >
                    <div className={`max-w-[80%] rounded-2xl p-4 text-sm ${
                      m.role === 'user'
                        ? 'bg-[#f55036] text-white rounded-tr-none'
                        : 'bg-[#181818] border border-[#262626] text-gray-200 rounded-tl-none'
                    }`}>
                      <p className="whitespace-pre-wrap">{m.content}</p>
                    </div>
                    {m.metrics && (
                      <div className="flex items-center gap-3 mt-1.5 px-1 text-[11px] text-gray-500 font-mono">
                        <span>{m.metrics.speed.toFixed(1)} T/s</span>
                        <span>•</span>
                        <span>{m.metrics.ttft}ms TTFT</span>
                        <span>•</span>
                        <span>{m.metrics.totalTime.toFixed(2)}s</span>
                      </div>
                    )}
                  </div>
                ))
              )}
              {error && (
                <div className="flex items-center gap-2 p-3 bg-red-500/10 border border-red-500/20 rounded-xl text-red-400 text-sm">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Input Area */}
            <div className="p-4 border-t border-[#262626] bg-[#121212]">
              <div className="flex gap-3">
                <textarea
                  value={userPrompt}
                  onChange={(e) => setUserPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSend();
                    }
                  }}
                  placeholder="Type a message..."
                  rows={2}
                  className="flex-1 bg-[#1a1a1a] border border-[#333] rounded-xl p-3 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-[#f55036] resize-none"
                />
                {isLoading ? (
                  <button
                    onClick={handleStop}
                    className="self-end p-3 bg-red-600 hover:bg-red-700 text-white rounded-xl transition-colors flex items-center justify-center"
                  >
                    <StopCircle className="w-5 h-5" />
                  </button>
                ) : (
                  <button
                    onClick={handleSend}
                    disabled={!userPrompt.trim()}
                    className="self-end p-3 bg-[#f55036] hover:bg-[#d43f27] disabled:opacity-50 disabled:hover:bg-[#f55036] text-white rounded-xl transition-colors flex items-center justify-center"
                  >
                    <Send className="w-5 h-5" />
                  </button>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

import { useEffect, useRef, useState } from 'react';
import { Bot, Layers, MapPin, Mic, MicOff, Navigation, RotateCcw, Send, Sparkles, Users, X } from 'lucide-react';
import { api } from '../../services/api.js';
import { useVoiceInput } from '../../hooks/useVoiceInput.js';

const DEFAULT_SUGGESTIONS = [
  'Main Gate to School of Management',
  'Crowded areas during lunch break',
  'Relocate route avoiding lunch break crowd to Library',
  'Crowded areas during event',
  'Find MCA faculty cabins'
];

const WELCOME_MSG = {
  id: 'welcome',
  role: 'assistant',
  text:
    'Hi! Ask me for walking directions, wheelchair/elevator routes, building locations, indoor floor maps, live pathway closures, or any of our 661 faculty cabins.',
  suggestions: DEFAULT_SUGGESTIONS,
  actions: []
};

export default function CampusChatbot({
  userPosition = null,
  manualStartId = 'university_entrance',
  onApplyRouteAction,
  onSelectLocation,
  onOpenFloorPlan,
  onNavigateToRoom,
  onViewFacultyOnMap,
  onNavigateToFaculty,
  onOpenTab,
  onShowCrowdOverlay
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState([WELCOME_MSG]);
  const [sending, setSending] = useState(false);
  const scrollRef = useRef(null);
  const chatContextRef = useRef({});

  useEffect(() => {
    if (isOpen && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [isOpen, messages, sending]);

  const sendPrompt = async (promptText) => {
    const clean = String(promptText ?? input).trim();
    if (!clean || sending) return;

    const userMsg = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: clean
    };
    setMessages((prev) => [...prev, userMsg]);
    if (promptText === undefined) setInput('');
    setSending(true);

    try {
      const res = await api.sendChatMessage({
        message: clean,
        userCoordinates: userPosition
          ? { latitude: userPosition.latitude, longitude: userPosition.longitude }
          : null,
        manualStartId,
        context: chatContextRef.current
      });

      if (res.context) {
        chatContextRef.current = res.context;
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: res.reply,
          actions: res.actions || [],
          suggestions: res.suggestions || []
        }
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e_${Date.now()}`,
          role: 'assistant',
          text: `Sorry, I could not reach the campus assistant right now (${err.message}).`,
          actions: [],
          suggestions: []
        }
      ]);
    } finally {
      setSending(false);
    }
  };

  const {
    supported: voiceSupported,
    listening: voiceListening,
    toggleListening: toggleVoice
  } = useVoiceInput({
    onTranscript: (spoken) => {
      setInput(spoken);
      sendPrompt(spoken);
    }
  });

  const handleActionClick = (action) => {
    if (!action) return;
    if (action.type === 'apply_route') {
      onApplyRouteAction?.(action);
    } else if (action.type === 'view_location' && action.location) {
      onSelectLocation?.(action.location);
    } else if (action.type === 'route_to_location' && action.location) {
      onSelectLocation?.(action.location, true);
    } else if (action.type === 'open_floor') {
      onOpenFloorPlan?.(action.buildingId, action.floorId, action.roomId);
    } else if (action.type === 'route_to_room' && action.room) {
      onNavigateToRoom?.(action.room, action.building, action.floor);
    } else if (action.type === 'view_faculty' && action.faculty) {
      onViewFacultyOnMap?.(action.faculty);
    } else if (action.type === 'navigate_faculty' && action.faculty) {
      onNavigateToFaculty?.(action.faculty);
    } else if (action.type === 'open_tab' && action.tab) {
      onOpenTab?.(action.tab);
    } else if (action.type === 'show_crowd_overlay') {
      onShowCrowdOverlay?.(action.timeSlot || 'auto');
    }
  };

  const getActionIcon = (type) => {
    if (type === 'open_floor') return <Layers size={13} />;
    if (type === 'view_location' || type === 'view_faculty') return <MapPin size={13} />;
    if (type === 'open_tab' || type === 'show_crowd_overlay') return <Users size={13} />;
    return <Navigation size={13} />;
  };

  return (
    <div className="pm-chatbot-root">
      {isOpen && (
        <div className="pm-chatbot-drawer" role="dialog" aria-label="Presidency Maps Assistant">
          <div className="pm-chatbot-header">
            <div className="pm-chatbot-title-wrap">
              <div className="pm-chatbot-avatar">
                <Bot size={18} />
              </div>
              <div>
                <div className="pm-chatbot-title">Presidency Maps Assistant</div>
                <div className="pm-chatbot-sub">Dijkstra Routing & Live Campus Data</div>
              </div>
            </div>
            <div className="pm-chatbot-head-actions">
              <button
                type="button"
                className="pm-chatbot-icon-btn"
                title="Reset conversation"
                onClick={() => {
                  chatContextRef.current = {};
                  setMessages([WELCOME_MSG]);
                }}
              >
                <RotateCcw size={15} />
              </button>
              <button
                type="button"
                className="pm-chatbot-icon-btn"
                title="Close assistant"
                onClick={() => setIsOpen(false)}
              >
                <X size={16} />
              </button>
            </div>
          </div>

          <div className="pm-chatbot-messages" ref={scrollRef}>
            {messages.map((msg) => (
              <div key={msg.id} className={`pm-chat-row ${msg.role}`}>
                <div className={`pm-chat-bubble ${msg.role}`}>
                  <div className="pm-chat-text">{msg.text}</div>

                  {msg.actions?.length > 0 && (
                    <div className="pm-chat-actions">
                      {msg.actions.map((act, idx) => (
                        <button
                          key={`${msg.id}-act-${idx}`}
                          type="button"
                          className={`pm-chat-action-btn ${act.type === 'apply_route' ? 'primary' : ''}`}
                          onClick={() => handleActionClick(act)}
                        >
                          {getActionIcon(act.type)}
                          <span>{act.label}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {msg.suggestions?.length > 0 && (
                    <div className="pm-chat-suggestions">
                      {msg.suggestions.map((sug) => (
                        <button
                          key={`${msg.id}-${sug}`}
                          type="button"
                          className="pm-chat-chip"
                          onClick={() => sendPrompt(sug)}
                        >
                          <Sparkles size={11} /> {sug}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}

            {sending && (
              <div className="pm-chat-row assistant">
                <div className="pm-chat-bubble assistant pm-chat-typing">
                  Checking campus graph & database...
                </div>
              </div>
            )}
          </div>

          <form
            className="pm-chatbot-input-row"
            onSubmit={(e) => {
              e.preventDefault();
              sendPrompt();
            }}
          >
            <input
              type="text"
              placeholder={voiceListening ? 'Listening...' : 'Ask for a route, faculty cabin, floor map...'}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={sending}
            />
            {voiceSupported && (
              <button
                type="button"
                className={`pm-chatbot-mic-btn ${voiceListening ? 'listening' : ''}`}
                onClick={toggleVoice}
                disabled={sending}
                title={voiceListening ? 'Stop voice input' : 'Speak campus query'}
                aria-label="Voice input"
              >
                {voiceListening ? <MicOff size={15} /> : <Mic size={15} />}
              </button>
            )}
            <button type="submit" disabled={!input.trim() || sending} title="Send message">
              <Send size={16} />
            </button>
          </form>
        </div>
      )}

      <button
        type="button"
        className={`pm-chatbot-fab ${isOpen ? 'open' : ''}`}
        onClick={() => setIsOpen((v) => !v)}
        title="Ask Presidency Maps Assistant"
        aria-label="Open Campus Chatbot"
      >
        {isOpen ? <X size={19} /> : <Bot size={19} />}
        <span>{isOpen ? 'Close Chat' : 'Campus AI'}</span>
      </button>
    </div>
  );
}

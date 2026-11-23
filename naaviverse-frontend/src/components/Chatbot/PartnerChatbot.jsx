import React, { useState, useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import axios from "axios";
import "./PartnerChatbot.scss";

// Reference chatbot logo
import chatbotLogo from "../../assets/images/assets/chatbot-logo.png";

const BASE_URL = process.env.REACT_APP_API_BASE_URL || "http://localhost:4545";

// Quick suggestion prompts tailored specifically for Naaviverse Partners
const SUGGESTED_PROMPTS = [
  {
    id: "paths",
    label: "My Paths",
    query: "How do I create and manage pathways in My Paths?",
    icon: (
      <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10" />
        <polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" fill="currentColor" fillOpacity="0.25" />
      </svg>
    ),
  },
  {
    id: "steps",
    label: "My Steps",
    query: "How do I author milestones with Macro, Micro, and Nano views in My Steps?",
    icon: (
      <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />
        <line x1="4" y1="22" x2="4" y2="15" />
      </svg>
    ),
  },
  {
    id: "crm",
    label: "Partner CRM",
    query: "How do I track students and client progress in CRM?",
    icon: (
      <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
        <path d="M16 3.13a4 4 0 0 1 0 7.75" />
      </svg>
    ),
  },
  {
    id: "marketplace",
    label: "Marketplace",
    query: "How do I list services and offerings in the Marketplace?",
    icon: (
      <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
        <line x1="3" y1="6" x2="21" y2="6" />
        <path d="M16 10a4 4 0 0 1-8 0" />
      </svg>
    ),
  },
  {
    id: "guide",
    label: "Page Guide",
    query: "What features are available on my current partner dashboard page?",
    icon: (
      <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10" />
        <line x1="12" y1="16" x2="12" y2="12" />
        <line x1="12" y1="8" x2="12.01" y2="8" />
      </svg>
    ),
  },
];

/**
 * Safe Markdown-like text formatter for AI responses
 */
const renderFormattedMessage = (text) => {
  if (!text) return null;

  const lines = text.split("\n");
  const elements = [];
  let currentList = [];
  let currentTable = [];

  const flushList = () => {
    if (currentList.length > 0) {
      elements.push(
        <ul key={`ul-${elements.length}`} className="naavi-partner-chat-bullet-list">
          {currentList.map((item, idx) => (
            <li key={idx}>{parseInlineText(item)}</li>
          ))}
        </ul>
      );
      currentList = [];
    }
  };

  const flushTable = () => {
    if (currentTable.length > 0) {
      const parsedRows = currentTable
        .map((row) => {
          const cells = row
            .split("|")
            .map((c) => c.trim())
            .filter((c, i, arr) => !(i === 0 && c === "") && !(i === arr.length - 1 && c === ""));
          return cells;
        })
        .filter((row) => row.length > 0 && !row.every((cell) => /^[-:\s]+$/.test(cell)));

      if (parsedRows.length > 0) {
        const headerRow = parsedRows[0];
        const bodyRows = parsedRows.slice(1);

        elements.push(
          <div key={`table-wrapper-${elements.length}`} className="naavi-partner-chat-table-wrapper">
            <table className="naavi-partner-chat-table">
              {headerRow && (
                <thead>
                  <tr>
                    {headerRow.map((cell, idx) => (
                      <th key={idx}>{parseInlineText(cell)}</th>
                    ))}
                  </tr>
                </thead>
              )}
              {bodyRows.length > 0 && (
                <tbody>
                  {bodyRows.map((row, rIdx) => (
                    <tr key={rIdx}>
                      {row.map((cell, cIdx) => (
                        <td key={cIdx}>{parseInlineText(cell)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              )}
            </table>
          </div>
        );
      }
      currentTable = [];
    }
  };

  const parseInlineText = (lineText) => {
    if (!lineText) return null;

    // Tokenize markdown bold (**text**), inline code (`code`), and markdown links [text](url)
    const tokens = [];
    const regex = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
    let lastIdx = 0;
    let match;

    while ((match = regex.exec(lineText)) !== null) {
      if (match.index > lastIdx) {
        tokens.push(lineText.substring(lastIdx, match.index));
      }
      const token = match[0];
      if (token.startsWith("**") && token.endsWith("**")) {
        tokens.push(
          <strong key={`b-${tokens.length}`}>{token.slice(2, -2)}</strong>
        );
      } else if (token.startsWith("`") && token.endsWith("`")) {
        tokens.push(
          <code key={`c-${tokens.length}`} className="naavi-partner-chat-code-inline">
            {token.slice(1, -1)}
          </code>
        );
      } else if (token.startsWith("[") && token.includes("](") && token.endsWith(")")) {
        const textMatch = token.match(/\[([^\]]+)\]\(([^)]+)\)/);
        if (textMatch) {
          tokens.push(
            <a
              key={`a-${tokens.length}`}
              href={textMatch[2]}
              target="_blank"
              rel="noopener noreferrer"
              className="naavi-partner-chat-link"
            >
              {textMatch[1]}
            </a>
          );
        } else {
          tokens.push(token);
        }
      }
      lastIdx = regex.lastIndex;
    }

    if (lastIdx < lineText.length) {
      tokens.push(lineText.substring(lastIdx));
    }

    return tokens.length > 0 ? tokens : lineText;
  };

  lines.forEach((line, index) => {
    const trimmed = line.trim();

    // Table rows
    if (trimmed.startsWith("|") && trimmed.endsWith("|")) {
      flushList();
      currentTable.push(trimmed);
      return;
    }

    // Flush any pending table
    flushTable();

    // Bullet items
    if (trimmed.startsWith("- ") || trimmed.startsWith("* ") || /^\d+\.\s/.test(trimmed)) {
      const content = trimmed.replace(/^[-*]\s+|\d+\.\s+/, "");
      currentList.push(content);
      return;
    }

    // Flush any pending list
    flushList();

    if (!trimmed) {
      elements.push(<div key={`spacer-${index}`} className="naavi-partner-chat-spacer" />);
      return;
    }

    // Headers
    if (trimmed.startsWith("### ")) {
      elements.push(
        <h5 key={`h5-${index}`} className="naavi-partner-chat-heading-h5">
          {parseInlineText(trimmed.replace(/^###\s+/, ""))}
        </h5>
      );
      return;
    }
    if (trimmed.startsWith("## ")) {
      elements.push(
        <h4 key={`h4-${index}`} className="naavi-partner-chat-heading-h4">
          {parseInlineText(trimmed.replace(/^##\s+/, ""))}
        </h4>
      );
      return;
    }

    // Blockquote / Tip
    if (trimmed.startsWith("> ")) {
      elements.push(
        <div key={`quote-${index}`} className="naavi-partner-chat-callout">
          {parseInlineText(trimmed.replace(/^>\s+/, ""))}
        </div>
      );
      return;
    }

    // Horizontal rule
    if (trimmed === "---" || trimmed === "***") {
      elements.push(<hr key={`hr-${index}`} className="naavi-partner-chat-divider" />);
      return;
    }

    // Standard paragraph
    elements.push(
      <p key={`p-${index}`} className="naavi-partner-chat-paragraph">
        {parseInlineText(trimmed)}
      </p>
    );
  });

  flushList();
  flushTable();
  return elements;
};

const PartnerChatbot = () => {
  const location = useLocation();
  const rawPath = location?.pathname || "";
  const pathname = rawPath.toLowerCase();

  // Restrict Partner Chatbot strictly to Partner Flow pages.
  // Explicitly excludes User Flow (/dashboard/users, /paths),
  // Admin Flow (/admin, /admin-dashboard), and public landing/auth pages.
  const isExcludedFlow =
    pathname.startsWith("/admin") ||
    pathname.startsWith("/admin-dashboard") ||
    pathname.startsWith("/admin-login") ||
    pathname.startsWith("/dashboard/users") ||
    pathname.startsWith("/dashboard/path") ||
    pathname.startsWith("/dashboard/step") ||
    pathname.startsWith("/paths") ||
    pathname.startsWith("/login") ||
    pathname.startsWith("/register") ||
    pathname.startsWith("/purchase/success");

  const isPartnerFlow =
    !isExcludedFlow &&
    (pathname.startsWith("/dashboard/accountants") ||
      pathname.startsWith("/partner/exclusive-dashboard") ||
      pathname.includes("/accountants"));

  const [isOpen, setIsOpen] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const [inputMessage, setInputMessage] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [hasUnread, setHasUnread] = useState(false);

  // Position & Draggable State for mobile and flexible positioning
  const [launcherPos, setLauncherPos] = useState(() => {
    try {
      const saved = sessionStorage.getItem("naavi_partner_chat_launcher_pos");
      if (saved) return JSON.parse(saved);
    } catch {}
    return null;
  });

  const [panelPos, setPanelPos] = useState(() => {
    try {
      const saved = sessionStorage.getItem("naavi_partner_chat_panel_pos");
      if (saved) return JSON.parse(saved);
    } catch {}
    return null;
  });

  const [isDraggingLauncher, setIsDraggingLauncher] = useState(false);
  const [isDraggingPanel, setIsDraggingPanel] = useState(false);
  const [isMobile, setIsMobile] = useState(() => {
    return typeof window !== "undefined" && window.innerWidth <= 768;
  });

  const launcherRef = useRef(null);
  const panelRef = useRef(null);
  const launcherHasMovedRef = useRef(false);
  const panelHasMovedRef = useRef(false);

  // Retrieve partner details from localStorage if logged in
  const [partnerName, setPartnerName] = useState("");

  const [messages, setMessages] = useState(() => {
    return [
      {
        id: "welcome",
        role: "assistant",
        content:
          "👋 **Welcome to Naaviverse Partner Portal!**\n\nI am **Partner Chatbot**, your dedicated AI assistant for managing educational pathways, creating learning milestones in **My Steps**, tracking enrolled students in **CRM**, and publishing offerings in the **Marketplace**.\n\nHow can I help you manage your partner portal today?",
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      },
    ];
  });

  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);

  // Update partner name from localStorage on mount and route changes
  useEffect(() => {
    try {
      const storedPartner = localStorage.getItem("partner");
      if (storedPartner) {
        const parsed = JSON.parse(storedPartner);
        const name =
          parsed.businessName ||
          parsed.username ||
          parsed.firstName ||
          (parsed.email ? parsed.email.split("@")[0] : "");
        setPartnerName(name || "");
      } else {
        setPartnerName("");
      }
    } catch (e) {
      setPartnerName("");
    }
  }, [location.pathname]);

  // Ensure chatbot automatically closes and resets whenever partner logs out or leaves partner flow
  useEffect(() => {
    const token = localStorage.getItem("authToken");
    if (!isPartnerFlow || !token) {
      setIsOpen(false);
      setIsClosing(false);
      setInputMessage("");
    }
  }, [location.pathname, isPartnerFlow]);

  // Listen for explicit logout/login events across the app to reset conversation and ensure closed state
  useEffect(() => {
    const handleResetSession = () => {
      setIsOpen(false);
      setIsClosing(false);
      setInputMessage("");
      setMessages([
        {
          id: "welcome",
          role: "assistant",
          content:
            "👋 **Welcome to Naaviverse Partner Portal!**\n\nI am **Partner Chatbot**, your dedicated AI assistant for managing educational pathways, creating learning milestones in **My Steps**, tracking enrolled students in **CRM**, and publishing offerings in the **Marketplace**.\n\nHow can I help you manage your partner portal today?",
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        },
      ]);
    };

    window.addEventListener("naavi:logout", handleResetSession);
    window.addEventListener("naavi:login", handleResetSession);
    return () => {
      window.removeEventListener("naavi:logout", handleResetSession);
      window.removeEventListener("naavi:login", handleResetSession);
    };
  }, []);

  // Auto scroll to bottom
  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    if (isOpen) {
      scrollToBottom();
      setHasUnread(false);
      // Focus input field when opened
      setTimeout(() => {
        inputRef.current?.focus();
      }, 300);
    }
  }, [isOpen, messages, isLoading]);

  // Smooth drawer close
  const closeChat = () => {
    if (isClosing) return;
    setIsClosing(true);
    setTimeout(() => {
      setIsOpen(false);
      setIsClosing(false);
    }, 280);
  };

  const openChat = () => {
    setIsClosing(false);
    setIsOpen(true);
  };

  // Close modal with Escape key
  useEffect(() => {
    const handleGlobalKeyDown = (e) => {
      if (e.key === "Escape" && isOpen && !isClosing) {
        closeChat();
      }
    };
    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, [isOpen, isClosing]);

  // Close modal when clicking on backdrop
  const handleBackdropClick = (e) => {
    if (e.target === e.currentTarget && !isClosing) {
      closeChat();
    }
  };

  // Toggle open/close
  const toggleChat = () => {
    if (isOpen) {
      closeChat();
    } else {
      openChat();
    }
  };

  // Bounds checking on resize/orientation change (mobile only)
  useEffect(() => {
    const handleResize = () => {
      const mobile = window.innerWidth <= 768;
      setIsMobile(mobile);

      if (!mobile) return;

      if (launcherPos && launcherRef.current) {
        const btnWidth = launcherRef.current.offsetWidth || 60;
        const btnHeight = launcherRef.current.offsetHeight || 60;
        const maxX = Math.max(8, window.innerWidth - btnWidth - 8);
        const maxY = Math.max(8, window.innerHeight - btnHeight - 8);
        setLauncherPos((prev) => {
          if (!prev) return prev;
          return {
            x: Math.max(8, Math.min(prev.x, maxX)),
            y: Math.max(8, Math.min(prev.y, maxY)),
          };
        });
      }
      if (panelPos && panelRef.current) {
        const panelWidth = panelRef.current.offsetWidth || 360;
        const panelHeight = panelRef.current.offsetHeight || 480;
        const maxX = Math.max(6, window.innerWidth - panelWidth - 6);
        const maxY = Math.max(6, window.innerHeight - panelHeight - 6);
        setPanelPos((prev) => {
          if (!prev) return prev;
          return {
            x: Math.max(6, Math.min(prev.x, maxX)),
            y: Math.max(6, Math.min(prev.y, maxY)),
          };
        });
      }
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [launcherPos, panelPos]);

  // Launcher Drag (mobile only)
  const handleLauncherStart = (e) => {
    // Only allow moving on mobile devices
    if (typeof window === "undefined" || window.innerWidth > 768) return;
    if (e.button !== undefined && e.button !== 0) return;
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;

    const btn = launcherRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();

    const startX = clientX;
    const startY = clientY;
    const startLeft = rect.left;
    const startTop = rect.top;

    launcherHasMovedRef.current = false;
    let moved = false;

    const handleMove = (moveEvent) => {
      const curX = moveEvent.touches ? moveEvent.touches[0].clientX : moveEvent.clientX;
      const curY = moveEvent.touches ? moveEvent.touches[0].clientY : moveEvent.clientY;

      const dx = curX - startX;
      const dy = curY - startY;

      if (!moved && (Math.abs(dx) > 4 || Math.abs(dy) > 4)) {
        moved = true;
        launcherHasMovedRef.current = true;
        setIsDraggingLauncher(true);
      }

      if (moved) {
        if (moveEvent.cancelable) moveEvent.preventDefault();

        const btnWidth = btn.offsetWidth || 60;
        const btnHeight = btn.offsetHeight || 60;

        let newX = startLeft + dx;
        let newY = startTop + dy;

        // Keep strictly within screen boundaries
        const minX = 8;
        const maxX = Math.max(8, window.innerWidth - btnWidth - 8);
        const minY = 8;
        const maxY = Math.max(8, window.innerHeight - btnHeight - 8);

        newX = Math.max(minX, Math.min(newX, maxX));
        newY = Math.max(minY, Math.min(newY, maxY));

        const newPos = { x: newX, y: newY };
        setLauncherPos(newPos);
        try {
          sessionStorage.setItem("naavi_partner_chat_launcher_pos", JSON.stringify(newPos));
        } catch {}
      }
    };

    const handleEnd = () => {
      setIsDraggingLauncher(false);
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleEnd);
      window.removeEventListener("pointercancel", handleEnd);
      window.removeEventListener("touchmove", handleMove);
      window.removeEventListener("touchend", handleEnd);
      window.removeEventListener("touchcancel", handleEnd);
      window.removeEventListener("mousemove", handleMove);
      window.removeEventListener("mouseup", handleEnd);

      if (moved) {
        setTimeout(() => {
          launcherHasMovedRef.current = false;
        }, 120);
      }
    };

    window.addEventListener("pointermove", handleMove, { passive: false });
    window.addEventListener("pointerup", handleEnd);
    window.addEventListener("pointercancel", handleEnd);
    window.addEventListener("touchmove", handleMove, { passive: false });
    window.addEventListener("touchend", handleEnd);
    window.addEventListener("touchcancel", handleEnd);
    window.addEventListener("mousemove", handleMove);
    window.addEventListener("mouseup", handleEnd);
  };

  const handleLauncherClick = (e) => {
    if (launcherHasMovedRef.current) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    toggleChat();
  };

  // Panel Drag (mobile only)
  const handlePanelStart = (e) => {
    // Only allow moving on mobile devices
    if (typeof window === "undefined" || window.innerWidth > 768) return;
    if (e.target.closest("button") || e.target.closest("svg") || e.target.closest("input")) {
      return;
    }
    if (e.button !== undefined && e.button !== 0) return;

    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;

    const panel = panelRef.current;
    if (!panel) return;
    const rect = panel.getBoundingClientRect();

    const startX = clientX;
    const startY = clientY;
    const startLeft = rect.left;
    const startTop = rect.top;

    panelHasMovedRef.current = false;
    let moved = false;

    const handleMove = (moveEvent) => {
      const curX = moveEvent.touches ? moveEvent.touches[0].clientX : moveEvent.clientX;
      const curY = moveEvent.touches ? moveEvent.touches[0].clientY : moveEvent.clientY;

      const dx = curX - startX;
      const dy = curY - startY;

      if (!moved && (Math.abs(dx) > 4 || Math.abs(dy) > 4)) {
        moved = true;
        panelHasMovedRef.current = true;
        setIsDraggingPanel(true);
      }

      if (moved) {
        if (moveEvent.cancelable) moveEvent.preventDefault();

        const panelWidth = panel.offsetWidth || 360;
        const panelHeight = panel.offsetHeight || 480;

        let newX = startLeft + dx;
        let newY = startTop + dy;

        // Keep strictly within screen boundaries
        const minX = 6;
        const maxX = Math.max(6, window.innerWidth - panelWidth - 6);
        const minY = 6;
        const maxY = Math.max(6, window.innerHeight - panelHeight - 6);

        newX = Math.max(minX, Math.min(newX, maxX));
        newY = Math.max(minY, Math.min(newY, maxY));

        const newPos = { x: newX, y: newY };
        setPanelPos(newPos);
        try {
          sessionStorage.setItem("naavi_partner_chat_panel_pos", JSON.stringify(newPos));
        } catch {}
      }
    };

    const handleEnd = () => {
      setIsDraggingPanel(false);
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleEnd);
      window.removeEventListener("pointercancel", handleEnd);
      window.removeEventListener("touchmove", handleMove);
      window.removeEventListener("touchend", handleEnd);
      window.removeEventListener("touchcancel", handleEnd);
      window.removeEventListener("mousemove", handleMove);
      window.removeEventListener("mouseup", handleEnd);

      if (moved) {
        setTimeout(() => {
          panelHasMovedRef.current = false;
        }, 120);
      }
    };

    window.addEventListener("pointermove", handleMove, { passive: false });
    window.addEventListener("pointerup", handleEnd);
    window.addEventListener("pointercancel", handleEnd);
    window.addEventListener("touchmove", handleMove, { passive: false });
    window.addEventListener("touchend", handleEnd);
    window.addEventListener("touchcancel", handleEnd);
    window.addEventListener("mousemove", handleMove);
    window.addEventListener("mouseup", handleEnd);
  };

  // Clear conversation
  const handleClearConversation = () => {
    setMessages([
      {
        id: `welcome-${Date.now()}`,
        role: "assistant",
        content: `👋 **Conversation cleared!**\n\nHello${
          partnerName ? " " + partnerName : ""
        }! I am ready to help you navigate your Partner Portal. You can ask about creating pathways in **My Paths**, authoring milestones in **My Steps**, tracking enrolled learners in **CRM**, or listing offerings in the **Marketplace**. What would you like to explore?`,
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      },
    ]);
  };

  // Send message handler
  const handleSendMessage = async (textToSend) => {
    const query = (textToSend || inputMessage).trim();
    if (!query || isLoading) return;

    const userMessageTime = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const newUserMessage = {
      id: `usr-${Date.now()}`,
      role: "user",
      content: query,
      timestamp: userMessageTime,
    };

    const updatedMessages = [...messages, newUserMessage];
    setMessages(updatedMessages);
    setInputMessage("");
    setIsLoading(true);

    // Format conversation history for API (filter welcome / limit to last 8 messages)
    const historyPayload = updatedMessages
      .filter((m) => m.id !== "welcome")
      .slice(-8)
      .map((m) => ({
        role: m.role,
        content: m.content,
      }));

    try {
      const response = await axios.post(
        `${BASE_URL}/api/chatbot/chat`,
        {
          message: query,
          conversationHistory: historyPayload,
          history: historyPayload,
          pageContext: location.pathname,
          userRole: "partner",
          userName: partnerName || undefined,
        },
        { timeout: 35000 }
      );

      const replyContent =
        response.data?.reply ||
        "I'm here to assist you with the Partner Portal! You can build pathways in **My Paths**, author milestones in **My Steps**, track clients in **CRM**, or list services in the **Marketplace**.";

      const aiMessage = {
        id: `ai-${Date.now()}`,
        role: "assistant",
        content: replyContent,
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      };

      setMessages((prev) => [...prev, aiMessage]);
      if (!isOpen) {
        setHasUnread(true);
      }
    } catch (error) {
      console.error("[Naavi Partner Chatbot API Error]:", error);
      const errorMessage = {
        id: `err-${Date.now()}`,
        role: "assistant",
        content:
          "I apologize, but I had trouble connecting to the partner engine. Please make sure you are connected or try asking your question again in a moment!",
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      };
      setMessages((prev) => [...prev, errorMessage]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  if (!isPartnerFlow) {
    return null;
  }

  return (
    <div className="naavi-partner-chatbot-root">
      {/* Floating Chat Trigger Button - Movable / Draggable on Mobile Only */}
      <button
        ref={launcherRef}
        type="button"
        className={`naavi-partner-chat-floating-btn ${isOpen ? "active" : ""} ${isMobile && isDraggingLauncher ? "is-dragging" : ""}`}
        onClick={handleLauncherClick}
        onPointerDown={handleLauncherStart}
        onTouchStart={handleLauncherStart}
        aria-label={isOpen ? "Close Partner Chatbot" : "Open Partner Chatbot"}
        title={isOpen ? "Close Assistant" : "Ask Partner AI"}
        style={
          isMobile && launcherPos
            ? {
                left: `${launcherPos.x}px`,
                top: `${launcherPos.y}px`,
                bottom: "auto",
                right: "auto",
                touchAction: "none",
                userSelect: "none",
              }
            : isMobile
            ? { touchAction: "none", userSelect: "none" }
            : undefined
        }
      >
        <span className="naavi-partner-chat-logo-ring">
          <img src={chatbotLogo} alt="Partner Chatbot Logo" className="naavi-partner-chat-avatar-img" />
        </span>
        {!isOpen && hasUnread && <span className="naavi-partner-chat-unread-dot" />}
        {!isOpen && (
          <span className="naavi-partner-chat-tooltip-pill">
            <span className="naavi-partner-chat-pill-dot" />
            Ask Partner AI
          </span>
        )}
      </button>

      {/* Modern Right-Side Sliding Drawer with Backdrop */}
      {(isOpen || isClosing) && (
        <div
          className={`naavi-partner-chat-backdrop ${isClosing ? "naavi-partner-chat-closing" : ""}`}
          onClick={handleBackdropClick}
          role="presentation"
        >
          <div
            ref={panelRef}
            className={`naavi-partner-chat-drawer naavi-partner-chat-modal ${isClosing ? "naavi-partner-chat-closing" : ""} ${isMobile && isDraggingPanel ? "is-dragging" : ""} ${isMobile && panelPos ? "is-moved" : ""}`}
            role="dialog"
            aria-modal="true"
            aria-label="Partner Chatbot Drawer"
            onClick={(e) => e.stopPropagation()}
            style={
              isMobile && panelPos
                ? {
                    position: "fixed",
                    left: `${panelPos.x}px`,
                    top: `${panelPos.y}px`,
                    bottom: "auto",
                    right: "auto",
                    margin: 0,
                    animation: isDraggingPanel ? "none" : undefined,
                  }
                : undefined
            }
          >
            {/* Header with Drag Handle (Mobile Only) */}
            <div
              className="naavi-partner-chat-header"
              onPointerDown={handlePanelStart}
              onTouchStart={handlePanelStart}
              style={isMobile ? { touchAction: "none", cursor: "grab" } : undefined}
            >
              {isMobile && <div className="naavi-partner-chat-drag-handle-bar" title="Drag to move panel" />}
              <div className="naavi-partner-chat-header-main">
                <div className="naavi-partner-chat-header-profile">
                  <div className="naavi-partner-chat-header-avatar">
                    <img src={chatbotLogo} alt="Partner Logo" />
                    <span className="naavi-partner-chat-online-badge" />
                  </div>
                  <div className="naavi-partner-chat-header-info">
                    <h3 className="naavi-partner-chat-title">Partner Chatbot</h3>
                    <span className="naavi-partner-chat-badge">Partner</span>
                  </div>
                </div>

                <div className="naavi-partner-chat-header-actions">
                  <button
                    type="button"
                    className="naavi-partner-chat-header-btn naavi-partner-chat-clear-btn"
                    onClick={handleClearConversation}
                    title="Clear conversation"
                    aria-label="Clear conversation"
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M10 11v6M14 11v6" />
                    </svg>
                  </button>

                  <button
                    type="button"
                    className="naavi-partner-chat-header-btn naavi-partner-chat-close-btn"
                    onClick={closeChat}
                    title="Close assistant"
                    aria-label="Close assistant"
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                      <line x1="18" y1="6" x2="6" y2="18" />
                      <line x1="6" y1="6" x2="18" y2="18" />
                    </svg>
                  </button>
                </div>
              </div>
            </div>

            {/* Messages Body */}
            <div className="naavi-partner-chat-body">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`naavi-partner-chat-message-row ${
                    msg.role === "user" ? "partner-user-message-row" : "partner-assistant-message-row"
                  }`}
                >
                  {msg.role === "assistant" && (
                    <div className="naavi-partner-chat-msg-avatar">
                      <img src={chatbotLogo} alt="Naavi Partner" />
                    </div>
                  )}

                  <div className={`naavi-partner-chat-bubble ${msg.role === "user" ? "partner-user-bubble" : "partner-assistant-bubble"}`}>
                    <div className="naavi-partner-chat-bubble-content">
                      {msg.role === "assistant" ? renderFormattedMessage(msg.content) : msg.content}
                    </div>
                    <span className="naavi-partner-chat-timestamp">{msg.timestamp}</span>
                  </div>
                </div>
              ))}

              {/* Typing Indicator */}
              {isLoading && (
                <div className="naavi-partner-chat-message-row partner-assistant-message-row">
                  <div className="naavi-partner-chat-msg-avatar">
                    <img src={chatbotLogo} alt="Naavi Partner" />
                  </div>
                  <div className="naavi-partner-chat-bubble partner-assistant-bubble partner-typing-bubble">
                    <div className="naavi-partner-typing-indicator">
                      <span className="partner-typing-dot" />
                      <span className="partner-typing-dot" />
                      <span className="partner-typing-dot" />
                    </div>
                  </div>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            {/* Quick Suggestion Pills */}
            <div className="naavi-partner-chat-suggestions">
              <div className="naavi-partner-chat-suggestions-scroll">
                {SUGGESTED_PROMPTS.map((prompt) => (
                  <button
                    key={prompt.id}
                    type="button"
                    className="naavi-partner-chat-pill-btn"
                    onClick={() => handleSendMessage(prompt.query)}
                    disabled={isLoading}
                  >
                    <span className="naavi-partner-chat-pill-icon">{prompt.icon}</span>
                    <span className="naavi-partner-chat-pill-label">{prompt.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Input Footer */}
            <div className="naavi-partner-chat-footer">
              <div className="naavi-partner-chat-input-wrapper">
                <input
                  ref={inputRef}
                  type="text"
                  className="naavi-partner-chat-input"
                  placeholder="Ask about paths, steps, CRM, or marketplace..."
                  value={inputMessage}
                  onChange={(e) => setInputMessage(e.target.value)}
                  onKeyDown={handleKeyDown}
                  disabled={isLoading}
                />
                <button
                  type="button"
                  className={`naavi-partner-chat-send-btn ${inputMessage.trim() && !isLoading ? "active" : ""}`}
                  onClick={() => handleSendMessage()}
                  disabled={!inputMessage.trim() || isLoading}
                  aria-label="Send message"
                >
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                    <line x1="22" y1="2" x2="11" y2="13" />
                    <polygon points="22 2 15 22 11 13 2 9 22 2" />
                  </svg>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default PartnerChatbot;


"use client";

import { useState, useEffect, useRef, useMemo } from "react";
import { useAuth } from "@/context/AuthContext";
import { db } from "@/lib/firebase";
import {
    collection,
    addDoc,
    query,
    orderBy,
    onSnapshot,
    Timestamp,
    limit,
    deleteDoc,
    doc,
    updateDoc,
    arrayUnion,
    arrayRemove,
    getDocs,
    startAfter,
    QueryDocumentSnapshot,
    DocumentData,
} from "firebase/firestore";
import { toast } from "react-hot-toast";
import styles from "./page.module.css";
import { Send, User as UserIcon, Trash2, AlertTriangle, LogOut, LogIn, Reply, X, SmilePlus, ChevronUp, Search, Sparkles } from "lucide-react";
import { AVATAR_STORAGE_KEY, getAvatarsForRole } from "@/lib/avatars";
import { validateMessageLinks, splitTextIntoSafeLinkSegments } from "@/lib/safeLinks";
import { getDailyQuestion } from "@/lib/dailyQuestions";

const REACTION_EMOJIS = ["😂", "❤️", "👍", "😮", "🎉"] as const;
const PAGE_SIZE = 50;
const SEARCH_PAGE_SIZE = 30;
const MAX_TEXTAREA_HEIGHT = 132;

interface ReplyMeta {
    id: string;
    userName: string;
    text: string;
}

interface ChatMessage {
    id: string;
    text: string;
    userId?: string;
    userName?: string;
    userPhoto?: string | null;
    avatar?: string | null;
    createdAt?: Timestamp;
    replyTo?: ReplyMeta | null;
    reactions?: Record<string, string[]>;
}

export default function Home() {
    const {
        user,
        loading,
        loginWithGoogle,
        loginWithEmail,
        signUpWithEmail,
        logout,
        updateUserProfile,
    } = useAuth();
    const [latestMessages, setLatestMessages] = useState<ChatMessage[]>([]);
    const [olderMessages, setOlderMessages] = useState<ChatMessage[]>([]);
    const [hasMoreOlder, setHasMoreOlder] = useState(false);
    const [isLoadingOlder, setIsLoadingOlder] = useState(false);
    const [newMessage, setNewMessage] = useState("");
    const [chatError, setChatError] = useState<"auth-required" | "error" | null>(null);
    const [isSending, setIsSending] = useState(false);
    const [replyTarget, setReplyTarget] = useState<ReplyMeta | null>(null);
    const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
    const [openReactionMsgId, setOpenReactionMsgId] = useState<string | null>(null);
    const [activeActionMsgId, setActiveActionMsgId] = useState<string | null>(null);
    const [isAvatarModalOpen, setIsAvatarModalOpen] = useState(false);
    const [selectedAvatar, setSelectedAvatar] = useState<string | null>(null);
    const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);
    const [authEmail, setAuthEmail] = useState("");
    const [authPassword, setAuthPassword] = useState("");
    const [isSignUpMode, setIsSignUpMode] = useState(false);
    const [authError, setAuthError] = useState("");
    const [isAuthSubmitting, setIsAuthSubmitting] = useState(false);
    const [isSearchOpen, setIsSearchOpen] = useState(false);
    const [searchQuery, setSearchQuery] = useState("");
    const [submittedQuery, setSubmittedQuery] = useState("");
    const [searchResults, setSearchResults] = useState<ChatMessage[]>([]);
    const [visibleSearchCount, setVisibleSearchCount] = useState(SEARCH_PAGE_SIZE);
    const [isSearching, setIsSearching] = useState(false);
    const [hasSearched, setHasSearched] = useState(false);
    const scrollRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLTextAreaElement>(null);
    const searchInputRef = useRef<HTMLInputElement>(null);
    const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const oldestDocRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
    const hasInitializedCursorRef = useRef(false);
    const isPrependingRef = useRef(false);
    const lastNewestMsgIdRef = useRef<string | null>(null);
    const allDocsCacheRef = useRef<QueryDocumentSnapshot<DocumentData>[] | null>(null);

    const messages = useMemo(() => {
        const map = new Map<string, ChatMessage>();
        for (const m of olderMessages) map.set(m.id, m);
        for (const m of latestMessages) map.set(m.id, m);
        return Array.from(map.values()).sort(
            (a, b) => (a.createdAt?.toMillis() ?? 0) - (b.createdAt?.toMillis() ?? 0)
        );
    }, [olderMessages, latestMessages]);

    const isTeacher = user?.email?.toLowerCase() === "chaesang@korea.kr";
    const avatarOptions = getAvatarsForRole(isTeacher);
    const dailyQuestion = useMemo(() => getDailyQuestion(), []);

    const handleAnswerDailyQuestion = () => {
        if (!user) {
            handleOpenLoginModal();
            return;
        }
        const prefix = `[오늘의 질문] ${dailyQuestion.question}\n`;
        setNewMessage((prev) => (prev.trim() ? prev : prefix));
        requestAnimationFrame(() => {
            const el = inputRef.current;
            if (el) {
                el.focus();
                el.setSelectionRange(el.value.length, el.value.length);
            }
        });
    };

    useEffect(() => {
        try {
            const savedAvatar = localStorage.getItem(AVATAR_STORAGE_KEY);
            if (savedAvatar) {
                setSelectedAvatar(savedAvatar);
                return;
            }
        } catch {
            // Ignore localStorage access errors
        }
        if (user?.photoURL) {
            setSelectedAvatar(user.photoURL);
        }
    }, [user]);

    const handleSelectAvatar = async (url: string) => {
        setSelectedAvatar(url);
        try {
            localStorage.setItem(AVATAR_STORAGE_KEY, url);
        } catch {
            // Ignore localStorage access errors
        }
        setIsAvatarModalOpen(false);
        if (user) {
            try {
                await updateUserProfile(url);
                toast.success("프로필 캐릭터가 변경되었습니다!");
            } catch (error) {
                console.error("Avatar update error:", error);
                toast.error("프로필 저장에 실패했습니다.");
            }
        } else {
            toast.success("프로필 캐릭터가 선택되었습니다!");
        }
    };

    useEffect(() => {
        if (!openReactionMsgId && !activeActionMsgId) return;
        const handleOutsideClick = (e: MouseEvent) => {
            const target = e.target as HTMLElement;
            if (!target.closest("[data-msg-control]")) {
                setOpenReactionMsgId(null);
                setActiveActionMsgId(null);
            }
        };
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                setOpenReactionMsgId(null);
                setActiveActionMsgId(null);
            }
        };
        document.addEventListener("mousedown", handleOutsideClick);
        document.addEventListener("keydown", handleKeyDown);
        return () => {
            document.removeEventListener("mousedown", handleOutsideClick);
            document.removeEventListener("keydown", handleKeyDown);
        };
    }, [openReactionMsgId, activeActionMsgId]);

    useEffect(() => {
        return () => {
            if (highlightTimerRef.current) {
                clearTimeout(highlightTimerRef.current);
            }
        };
    }, []);

    useEffect(() => {
        if (loading) return;

        oldestDocRef.current = null;
        hasInitializedCursorRef.current = false;
        allDocsCacheRef.current = null;
        setOlderMessages([]);
        setHasMoreOlder(false);

        const q = query(
            collection(db, "chats"),
            orderBy("createdAt", "desc"),
            limit(PAGE_SIZE)
        );

        const unsubscribe = onSnapshot(
            q,
            (snapshot) => {
                const data = snapshot.docs.map((d) => ({
                    id: d.id,
                    ...(d.data() as Omit<ChatMessage, "id">),
                }));
                if (!hasInitializedCursorRef.current) {
                    hasInitializedCursorRef.current = true;
                    if (snapshot.docs.length > 0) {
                        oldestDocRef.current = snapshot.docs[snapshot.docs.length - 1];
                    }
                    setHasMoreOlder(snapshot.docs.length >= PAGE_SIZE);
                }
                setLatestMessages(data.reverse());
                setChatError(null);
            },
            (error) => {
                if (error.code === "permission-denied") {
                    setChatError("auth-required");
                } else {
                    console.error("Chat snapshot error:", error);
                    setChatError("error");
                }
            }
        );

        return () => unsubscribe();
    }, [loading, user]);

    useEffect(() => {
        const el = scrollRef.current;
        if (!el) return;
        if (isPrependingRef.current) {
            isPrependingRef.current = false;
            return;
        }
        const newestId = messages.length > 0 ? messages[messages.length - 1].id : null;
        if (newestId && newestId !== lastNewestMsgIdRef.current) {
            lastNewestMsgIdRef.current = newestId;
            el.scrollTop = el.scrollHeight;
        }
    }, [messages]);

    const loadOlderMessages = async () => {
        if (!hasMoreOlder || isLoadingOlder || !oldestDocRef.current) return;
        const el = scrollRef.current;
        const prevScrollHeight = el ? el.scrollHeight : 0;
        const prevScrollTop = el ? el.scrollTop : 0;

        setIsLoadingOlder(true);
        isPrependingRef.current = true;
        try {
            const qOlder = query(
                collection(db, "chats"),
                orderBy("createdAt", "desc"),
                startAfter(oldestDocRef.current),
                limit(PAGE_SIZE)
            );
            const snap = await getDocs(qOlder);
            if (snap.docs.length > 0) {
                oldestDocRef.current = snap.docs[snap.docs.length - 1];
                const fetched = snap.docs
                    .map((d) => ({
                        id: d.id,
                        ...(d.data() as Omit<ChatMessage, "id">),
                    }))
                    .reverse();
                setOlderMessages((prev) => [...fetched, ...prev]);

                requestAnimationFrame(() => {
                    if (el) {
                        const newScrollHeight = el.scrollHeight;
                        el.scrollTop = newScrollHeight - prevScrollHeight + prevScrollTop;
                    }
                });
            }
            setHasMoreOlder(snap.docs.length >= PAGE_SIZE);
        } catch (error) {
            isPrependingRef.current = false;
            console.error("Load older messages error:", error);
            toast.error("이전 대화를 불러오지 못했습니다.");
        } finally {
            setIsLoadingOlder(false);
        }
    };

    useEffect(() => {
        const el = inputRef.current;
        if (!el) return;
        el.style.height = "auto";
        const nextHeight = Math.min(el.scrollHeight, MAX_TEXTAREA_HEIGHT);
        el.style.height = `${nextHeight}px`;
        el.style.overflowY = el.scrollHeight > MAX_TEXTAREA_HEIGHT ? "auto" : "hidden";
    }, [newMessage]);

    const handleSendMessage = async (e?: React.FormEvent) => {
        if (e) e.preventDefault();
        const trimmed = newMessage.trim();
        if (!user || !trimmed || isSending) return;

        const linkCheck = validateMessageLinks(trimmed);
        if (!linkCheck.ok) {
            toast.error(linkCheck.reason);
            return;
        }

        setIsSending(true);
        try {
            const currentAvatar = selectedAvatar || user.photoURL || null;
            const payload: {
                text: string;
                userId: string;
                userName: string;
                userPhoto: string | null;
                avatar: string | null;
                createdAt: Timestamp;
                replyTo?: ReplyMeta;
            } = {
                text: trimmed,
                userId: user.uid,
                userName: isTeacher
                    ? "선생님"
                    : user.displayName || user.email?.split("@")[0] || "익명",
                userPhoto: currentAvatar,
                avatar: currentAvatar,
                createdAt: Timestamp.now(),
            };

            if (replyTarget) {
                payload.replyTo = {
                    id: replyTarget.id,
                    userName: replyTarget.userName,
                    text: replyTarget.text,
                };
            }

            await addDoc(collection(db, "chats"), payload);
            setNewMessage("");
            setReplyTarget(null);
            if (inputRef.current) {
                inputRef.current.style.height = "auto";
                inputRef.current.style.overflowY = "hidden";
            }
        } catch (error) {
            console.error(error);
            toast.error("메시지 전송에 실패했습니다.");
        } finally {
            setIsSending(false);
        }
    };

    const handleSelectReply = (msg: ChatMessage) => {
        if (!user) {
            toast("로그인 후 답장할 수 있습니다.");
            return;
        }
        const summary = msg.text.length > 80 ? `${msg.text.slice(0, 80)}…` : msg.text;
        setReplyTarget({
            id: msg.id,
            userName: formatSenderName(msg.userName),
            text: summary,
        });
        setActiveActionMsgId(null);
        setOpenReactionMsgId(null);
        inputRef.current?.focus();
    };

    const handleToggleReaction = async (msg: ChatMessage, emoji: string) => {
        if (!user) {
            toast("로그인 후 반응을 남길 수 있습니다.");
            return;
        }
        const alreadyReacted = (msg.reactions?.[emoji] ?? []).includes(user.uid);
        setOpenReactionMsgId(null);
        setActiveActionMsgId(null);
        try {
            await updateDoc(doc(db, "chats", msg.id), {
                [`reactions.${emoji}`]: alreadyReacted
                    ? arrayRemove(user.uid)
                    : arrayUnion(user.uid),
            });
            setOlderMessages((prev) =>
                prev.map((item) => {
                    if (item.id !== msg.id) return item;
                    const currentUsers = item.reactions?.[emoji] ?? [];
                    const nextUsers = alreadyReacted
                        ? currentUsers.filter((uid) => uid !== user.uid)
                        : currentUsers.includes(user.uid)
                        ? currentUsers
                        : [...currentUsers, user.uid];
                    return {
                        ...item,
                        reactions: {
                            ...(item.reactions ?? {}),
                            [emoji]: nextUsers,
                        },
                    };
                })
            );
        } catch (error) {
            console.error("Reaction toggle error:", error);
            toast.error("반응을 반영하지 못했습니다. 잠시 후 다시 시도해 주세요.");
        }
    };

    const handleScrollToOriginal = (targetId: string) => {
        const targetEl = document.getElementById(`msg-${targetId}`);
        if (!targetEl) {
            if (hasMoreOlder) {
                toast("위쪽 '이전 대화 더 보기'를 눌러 원본 메시지를 불러와 주세요.");
            } else {
                toast("원본 메시지를 찾을 수 없습니다.");
            }
            return;
        }
        targetEl.scrollIntoView({ behavior: "smooth", block: "center" });
        setHighlightedMsgId(null);
        if (highlightTimerRef.current) {
            clearTimeout(highlightTimerRef.current);
        }
        requestAnimationFrame(() => {
            setHighlightedMsgId(targetId);
            highlightTimerRef.current = setTimeout(() => {
                setHighlightedMsgId(null);
            }, 1800);
        });
    };

    const handleDeleteMessage = async (msgId: string) => {
        if (!confirm("이 메시지를 삭제하시겠습니까?")) return;
        try {
            await deleteDoc(doc(db, "chats", msgId));
            setOlderMessages((prev) => prev.filter((item) => item.id !== msgId));
            toast.success("메시지가 삭제되었습니다.");
        } catch (error) {
            console.error("Delete error:", error);
            toast.error("메시지 삭제에 실패했습니다.");
        }
    };

    const handleOpenLoginModal = () => {
        setAuthError("");
        setIsLoginModalOpen(true);
    };

    const getAuthErrorMessage = (error: unknown, isSignUp: boolean) => {
        const code = (error as { code?: string })?.code;
        switch (code) {
            case "auth/invalid-credential":
            case "auth/wrong-password":
            case "auth/user-not-found":
                return "이메일 또는 비밀번호를 다시 확인해 주세요.";
            case "auth/invalid-email":
                return "올바른 이메일 주소 형식으로 입력해 주세요.";
            case "auth/email-already-in-use":
                return "이미 가입된 이메일 주소입니다. 로그인으로 전환해 주세요.";
            case "auth/weak-password":
                return "비밀번호는 6자 이상으로 입력해 주세요.";
            case "auth/operation-not-allowed":
                return "현재 이메일/비밀번호 로그인이 비활성화되어 있습니다. 관리자에게 문의해 주세요.";
            default:
                return isSignUp
                    ? "회원가입에 실패했습니다. 입력 내용을 확인해 주세요."
                    : "로그인에 실패했습니다. 정보를 다시 확인해 주세요.";
        }
    };

    const handleGoogleLogin = async () => {
        setAuthError("");
        setIsAuthSubmitting(true);
        try {
            await loginWithGoogle();
            setIsLoginModalOpen(false);
            setAuthEmail("");
            setAuthPassword("");
        } catch (error) {
            console.error("Login error:", error);
            setAuthError("구글 로그인에 실패했습니다.");
            toast.error("구글 로그인에 실패했습니다.");
        } finally {
            setIsAuthSubmitting(false);
        }
    };

    const handleEmailAuth = async (e: React.FormEvent) => {
        e.preventDefault();
        setAuthError("");
        if (!authEmail.trim() || !authPassword) {
            setAuthError("이메일과 비밀번호를 모두 입력해 주세요.");
            return;
        }
        setIsAuthSubmitting(true);
        try {
            if (isSignUpMode) {
                await signUpWithEmail(authEmail.trim(), authPassword);
                toast.success("회원가입이 완료되었습니다!");
            } else {
                await loginWithEmail(authEmail.trim(), authPassword);
            }
            setIsLoginModalOpen(false);
            setAuthEmail("");
            setAuthPassword("");
            setIsSignUpMode(false);
        } catch (error) {
            console.error("Email auth error:", error);
            setAuthError(getAuthErrorMessage(error, isSignUpMode));
        } finally {
            setIsAuthSubmitting(false);
        }
    };

    const formatSenderName = (name?: string) => {
        if (name === "선생님" || name === "chaesang") return "임채상 선생님";
        if (name === "오늘의 질문") return "오늘의 질문";
        return `${name || "익명"} 친구`;
    };

    const renderHighlightedText = (text: string, keyword: string) => {
        const trimmed = keyword.trim();
        if (!trimmed) return text;
        const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const regex = new RegExp(`(${escaped})`, "gi");
        const parts = text.split(regex);
        return parts.map((part, idx) =>
            part.toLowerCase() === trimmed.toLowerCase() ? (
                <mark key={idx} className={styles.searchHighlight}>
                    {part}
                </mark>
            ) : (
                <span key={idx}>{part}</span>
            )
        );
    };

    const handleOpenSearch = () => {
        setIsSearchOpen(true);
        requestAnimationFrame(() => {
            searchInputRef.current?.focus();
        });
    };

    const handleCloseSearch = () => {
        setIsSearchOpen(false);
        setSearchQuery("");
        setSubmittedQuery("");
        setSearchResults([]);
        setVisibleSearchCount(SEARCH_PAGE_SIZE);
        setHasSearched(false);
        allDocsCacheRef.current = null;
    };

    const handleExecuteSearch = async (e?: React.FormEvent) => {
        if (e) e.preventDefault();
        const trimmed = searchQuery.trim();
        if (!trimmed) {
            setSearchResults([]);
            setSubmittedQuery("");
            setHasSearched(false);
            return;
        }
        if (!user) {
            toast("로그인 후 이전 대화를 검색할 수 있습니다.");
            return;
        }

        setIsSearching(true);
        setSubmittedQuery(trimmed);
        setVisibleSearchCount(SEARCH_PAGE_SIZE);
        try {
            let docs = allDocsCacheRef.current;
            if (!docs) {
                const qAll = query(collection(db, "chats"), orderBy("createdAt", "desc"));
                const snap = await getDocs(qAll);
                docs = snap.docs;
                allDocsCacheRef.current = docs;
            }

            const lowerKeyword = trimmed.toLowerCase();
            const mergedMap = new Map<string, ChatMessage>();
            for (const d of docs) {
                mergedMap.set(d.id, {
                    id: d.id,
                    ...(d.data() as Omit<ChatMessage, "id">),
                });
            }
            for (const m of latestMessages) {
                mergedMap.set(m.id, m);
            }

            const matched = Array.from(mergedMap.values())
                .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0))
                .filter((msg) => {
                    const textMatch = (msg.text || "").toLowerCase().includes(lowerKeyword);
                    const rawNameMatch = (msg.userName || "").toLowerCase().includes(lowerKeyword);
                    const displayNameMatch = formatSenderName(msg.userName)
                        .toLowerCase()
                        .includes(lowerKeyword);
                    return textMatch || rawNameMatch || displayNameMatch;
                });

            setSearchResults(matched);
            setHasSearched(true);
        } catch (error) {
            console.error("Search error:", error);
            toast.error("대화를 검색하지 못했습니다. 잠시 후 다시 시도해 주세요.");
        } finally {
            setIsSearching(false);
        }
    };

    const handleJumpToSearchResult = (targetMsg: ChatMessage) => {
        const triggerScrollAndHighlight = (id: string) => {
            const targetEl = document.getElementById(`msg-${id}`);
            if (!targetEl) return false;
            targetEl.scrollIntoView({ behavior: "smooth", block: "center" });
            setHighlightedMsgId(null);
            if (highlightTimerRef.current) {
                clearTimeout(highlightTimerRef.current);
            }
            requestAnimationFrame(() => {
                setHighlightedMsgId(id);
                highlightTimerRef.current = setTimeout(() => {
                    setHighlightedMsgId(null);
                }, 1800);
            });
            return true;
        };

        setIsSearchOpen(false);

        if (triggerScrollAndHighlight(targetMsg.id)) {
            return;
        }

        const cachedDocs = allDocsCacheRef.current;
        if (cachedDocs) {
            const targetIndex = cachedDocs.findIndex((d) => d.id === targetMsg.id);
            if (targetIndex !== -1) {
                const endIndex = Math.min(cachedDocs.length - 1, targetIndex + 20);
                const slice = cachedDocs.slice(0, endIndex + 1);
                const olderFetched = slice
                    .map((d) => ({
                        id: d.id,
                        ...(d.data() as Omit<ChatMessage, "id">),
                    }))
                    .reverse();

                isPrependingRef.current = true;
                oldestDocRef.current = cachedDocs[endIndex];
                setHasMoreOlder(endIndex < cachedDocs.length - 1);
                setOlderMessages(olderFetched);

                requestAnimationFrame(() => {
                    requestAnimationFrame(() => {
                        triggerScrollAndHighlight(targetMsg.id);
                    });
                });
                return;
            }
        }

        toast("위쪽 '이전 대화 더 보기'를 눌러 해당 메시지를 불러와 주세요.");
    };

    return (
        <div className={styles.container}>
            <header className={styles.header}>
                <div className={styles.headerTop}>
                    <h1 className={styles.title}>💬 5학년 1반 오픈채팅방</h1>
                    <div className={styles.authArea}>
                        <button
                            type="button"
                            onClick={isSearchOpen ? handleCloseSearch : handleOpenSearch}
                            className={`${styles.iconHeaderBtn} ${
                                isSearchOpen ? styles.iconHeaderBtnActive : ""
                            }`}
                            title="이전 대화 검색"
                            aria-label="이전 대화 검색"
                            aria-expanded={isSearchOpen}
                        >
                            <Search size={17} />
                        </button>
                        <button
                            type="button"
                            onClick={() => setIsAvatarModalOpen(true)}
                            className={styles.profilePickerBtn}
                            title="프로필 캐릭터 변경"
                            aria-label="프로필 캐릭터 변경"
                        >
                            {selectedAvatar || user?.photoURL ? (
                                <img
                                    src={selectedAvatar || user?.photoURL || ""}
                                    alt="내 프로필 캐릭터"
                                    className={styles.headerAvatarImg}
                                />
                            ) : (
                                <div className={styles.headerAvatarPlaceholder}>
                                    <UserIcon size={18} />
                                </div>
                            )}
                        </button>
                        {user ? (
                            <>
                                <span className={styles.currentUserName}>
                                    {isTeacher
                                        ? "임채상 선생님"
                                        : `${user.displayName || user.email?.split("@")[0] || "친구"}`}
                                </span>
                                <button
                                    type="button"
                                    onClick={logout}
                                    className={styles.authBtn}
                                    title="로그아웃"
                                >
                                    <LogOut size={16} />
                                    <span>로그아웃</span>
                                </button>
                            </>
                        ) : (
                            <button
                                type="button"
                                onClick={handleOpenLoginModal}
                                className={`${styles.authBtn} ${styles.loginBtn}`}
                            >
                                <LogIn size={16} />
                                <span>로그인</span>
                            </button>
                        )}
                    </div>
                </div>

                <div className={styles.noticeBanner} role="note" aria-label="홈페이지 종료 및 운영 정책 안내">
                    <AlertTriangle size={18} className={styles.noticeIcon} />
                    <div className={styles.noticeText}>
                        <p className={styles.closureLine}>
                            2026학년도 5학년 1반 홈페이지는 종료되었습니다. 오픈채팅방만 운영합니다.
                        </p>
                        <p className={styles.policyLine}>
                            욕설 및 도배 등 불건전한 사용이 있을 경우 오픈채팅방이 폐쇄될 수 있으니 모두 채팅 예절을 꼭 지켜 주세요.
                        </p>
                    </div>
                </div>

                <div className={styles.dailyQuestionBanner} role="region" aria-label="오늘의 질문">
                    <div className={styles.dailyQuestionContent}>
                        <span className={styles.dailyQuestionBadge}>
                            <Sparkles size={13} />
                            오늘의 질문 #{dailyQuestion.index + 1}
                        </span>
                        <p className={styles.dailyQuestionText}>{dailyQuestion.question}</p>
                    </div>
                    <button
                        type="button"
                        onClick={handleAnswerDailyQuestion}
                        className={styles.dailyQuestionBtn}
                    >
                        답하기
                    </button>
                </div>

                {isSearchOpen && (
                    <div className={styles.searchPanel}>
                        <form onSubmit={handleExecuteSearch} className={styles.searchForm}>
                            <Search size={16} className={styles.searchFormIcon} />
                            <input
                                ref={searchInputRef}
                                type="search"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                placeholder="메시지 내용 또는 작성자 검색"
                                className={styles.searchInput}
                            />
                            <button
                                type="submit"
                                disabled={isSearching || !searchQuery.trim()}
                                className={styles.searchSubmitBtn}
                            >
                                {isSearching ? "검색 중..." : "검색"}
                            </button>
                            <button
                                type="button"
                                onClick={handleCloseSearch}
                                className={styles.searchCloseBtn}
                                aria-label="검색 닫기"
                                title="검색 닫기"
                            >
                                <X size={17} />
                            </button>
                        </form>

                        {hasSearched && (
                            <div className={styles.searchResultsWrap}>
                                {searchResults.length === 0 ? (
                                    <p className={styles.searchEmpty}>검색 결과가 없습니다.</p>
                                ) : (
                                    <>
                                        <p className={styles.searchCount}>
                                            &ldquo;{submittedQuery}&rdquo; 검색 결과{" "}
                                            {searchResults.length}건
                                        </p>
                                        <ul className={styles.searchResultList}>
                                            {searchResults
                                                .slice(0, visibleSearchCount)
                                                .map((item) => (
                                                    <li key={item.id}>
                                                        <button
                                                            type="button"
                                                            className={styles.searchResultItem}
                                                            onClick={() =>
                                                                handleJumpToSearchResult(item)
                                                            }
                                                        >
                                                            <div className={styles.searchResultMeta}>
                                                                <span
                                                                    className={
                                                                        styles.searchResultAuthor
                                                                    }
                                                                >
                                                                    {renderHighlightedText(
                                                                        formatSenderName(
                                                                            item.userName
                                                                        ),
                                                                        submittedQuery
                                                                    )}
                                                                </span>
                                                                <span
                                                                    className={
                                                                        styles.searchResultDate
                                                                    }
                                                                >
                                                                    {item.createdAt
                                                                        ?.toDate()
                                                                        .toLocaleString("ko-KR", {
                                                                            month: "numeric",
                                                                            day: "numeric",
                                                                            hour: "2-digit",
                                                                            minute: "2-digit",
                                                                        })}
                                                                </span>
                                                            </div>
                                                            <p className={styles.searchResultText}>
                                                                {renderHighlightedText(
                                                                    item.text,
                                                                    submittedQuery
                                                                )}
                                                            </p>
                                                        </button>
                                                    </li>
                                                ))}
                                        </ul>
                                        {searchResults.length > visibleSearchCount && (
                                            <button
                                                type="button"
                                                className={styles.searchMoreBtn}
                                                onClick={() =>
                                                    setVisibleSearchCount(
                                                        (prev) => prev + SEARCH_PAGE_SIZE
                                                    )
                                                }
                                            >
                                                더 보기 (
                                                {searchResults.length - visibleSearchCount}건 남음)
                                            </button>
                                        )}
                                    </>
                                )}
                            </div>
                        )}
                    </div>
                )}
            </header>

            <main className={styles.chatWrapper}>
                <div className={styles.messageList} ref={scrollRef}>
                    {chatError === "auth-required" && !user ? (
                        <div className={styles.centerNotice}>
                            <p>대화 내용을 보거나 메시지를 보내려면 로그인해 주세요.</p>
                            <button
                                type="button"
                                onClick={handleOpenLoginModal}
                                className={styles.inlineLoginBtn}
                            >
                                <LogIn size={18} />
                                <span>로그인하고 오픈채팅 참여하기</span>
                            </button>
                        </div>
                    ) : chatError === "error" ? (
                        <div className={styles.centerNotice}>
                            <p>채팅을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</p>
                        </div>
                    ) : messages.length === 0 ? (
                        <div className={styles.centerNotice}>
                            <p>아직 메시지가 없어요. 첫 인사를 남겨 보세요! 👋</p>
                        </div>
                    ) : (
                        <>
                            {hasMoreOlder ? (
                                <div className={styles.loadMoreWrap}>
                                    <button
                                        type="button"
                                        onClick={loadOlderMessages}
                                        disabled={isLoadingOlder}
                                        className={styles.loadMoreBtn}
                                    >
                                        <ChevronUp size={15} />
                                        <span>
                                            {isLoadingOlder
                                                ? "이전 대화 불러오는 중..."
                                                : "이전 대화 더 보기"}
                                        </span>
                                    </button>
                                </div>
                            ) : (
                                <div className={styles.historyStart}>처음 대화입니다.</div>
                            )}
                            {messages.map((msg) => {
                            const reactionEntries = REACTION_EMOJIS.map((emoji) => [
                                emoji,
                                msg.reactions?.[emoji] ?? [],
                            ] as const).filter(([, users]) => users.length > 0);
                            const isPickerOpen = openReactionMsgId === msg.id;
                            const isActionsOpen = activeActionMsgId === msg.id || isPickerOpen;
                            const hasAnyAction = !!user || isTeacher;

                            return (
                                <div
                                    key={msg.id}
                                    id={`msg-${msg.id}`}
                                    className={`${styles.messageItem} ${
                                        msg.userId === user?.uid ? styles.myMessage : ""
                                    } ${
                                        highlightedMsgId === msg.id ? styles.highlightedMessage : ""
                                    }`}
                                >
                                    <div className={styles.profile}>
                                        {msg.avatar || msg.userPhoto ? (
                                            <img
                                                src={msg.avatar || msg.userPhoto || ""}
                                                alt="profile"
                                            />
                                        ) : (
                                            <div className={styles.avatarPlaceholder}>
                                                <UserIcon size={18} />
                                            </div>
                                        )}
                                    </div>
                                    <div className={styles.content} data-msg-control>
                                        <span className={styles.userName}>
                                            {formatSenderName(msg.userName)}
                                        </span>
                                        <div className={styles.bubbleRow}>
                                            <div className={styles.bubbleWrap}>
                                                <div
                                                    className={styles.bubble}
                                                    onClick={() => {
                                                        if (!hasAnyAction) return;
                                                        if (isActionsOpen) {
                                                            setActiveActionMsgId(null);
                                                            setOpenReactionMsgId(null);
                                                        } else {
                                                            setActiveActionMsgId(msg.id);
                                                            setOpenReactionMsgId(null);
                                                        }
                                                    }}
                                                >
                                                    {msg.replyTo && (
                                                        <button
                                                            type="button"
                                                            className={styles.replyQuote}
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                handleScrollToOriginal(
                                                                    msg.replyTo!.id
                                                                );
                                                            }}
                                                            title="원본 메시지로 이동"
                                                        >
                                                            <span className={styles.replyQuoteAuthor}>
                                                                {msg.replyTo.userName}에게 답장
                                                            </span>
                                                            <span className={styles.replyQuoteText}>
                                                                {msg.replyTo.text}
                                                            </span>
                                                        </button>
                                                    )}
                                                    <p>
                                                        {splitTextIntoSafeLinkSegments(msg.text).map(
                                                            (seg, idx) =>
                                                                seg.type === "link" ? (
                                                                    <a
                                                                        key={idx}
                                                                        href={seg.href}
                                                                        target="_blank"
                                                                        rel="noopener noreferrer"
                                                                        className={styles.chatLink}
                                                                        onClick={(e) =>
                                                                            e.stopPropagation()
                                                                        }
                                                                    >
                                                                        {seg.value}
                                                                    </a>
                                                                ) : (
                                                                    <span key={idx}>{seg.value}</span>
                                                                )
                                                        )}
                                                    </p>
                                                </div>

                                                {hasAnyAction && (
                                                    <div
                                                        className={`${styles.msgActions} ${
                                                            isActionsOpen ? styles.msgActionsOpen : ""
                                                        }`}
                                                    >
                                                        {user && (
                                                            <>
                                                                <div className={styles.reactionTriggerWrap}>
                                                                    <button
                                                                        type="button"
                                                                        onClick={(e) => {
                                                                            e.stopPropagation();
                                                                            setOpenReactionMsgId(
                                                                                isPickerOpen
                                                                                    ? null
                                                                                    : msg.id
                                                                            );
                                                                            setActiveActionMsgId(
                                                                                msg.id
                                                                            );
                                                                        }}
                                                                        className={styles.msgReactionBtn}
                                                                        title="반응 남기기"
                                                                        aria-label="반응 남기기"
                                                                        aria-expanded={isPickerOpen}
                                                                    >
                                                                        <SmilePlus size={14} />
                                                                    </button>
                                                                    {isPickerOpen && (
                                                                        <div
                                                                            className={
                                                                                styles.reactionPicker
                                                                            }
                                                                            role="menu"
                                                                            aria-label="반응 이모지 선택"
                                                                        >
                                                                            {REACTION_EMOJIS.map(
                                                                                (emoji) => {
                                                                                    const active = (
                                                                                        msg.reactions?.[
                                                                                            emoji
                                                                                        ] ?? []
                                                                                    ).includes(
                                                                                        user.uid
                                                                                    );
                                                                                    return (
                                                                                        <button
                                                                                            key={emoji}
                                                                                            type="button"
                                                                                            role="menuitem"
                                                                                            className={`${
                                                                                                styles.reactionEmojiBtn
                                                                                            } ${
                                                                                                active
                                                                                                    ? styles.reactionEmojiBtnActive
                                                                                                    : ""
                                                                                            }`}
                                                                                            onClick={(e) => {
                                                                                                e.stopPropagation();
                                                                                                handleToggleReaction(
                                                                                                    msg,
                                                                                                    emoji
                                                                                                );
                                                                                            }}
                                                                                            aria-label={`${emoji} 반응`}
                                                                                        >
                                                                                            {emoji}
                                                                                        </button>
                                                                                    );
                                                                                }
                                                                            )}
                                                                        </div>
                                                                    )}
                                                                </div>
                                                                <button
                                                                    type="button"
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        handleSelectReply(msg);
                                                                    }}
                                                                    className={styles.msgReplyBtn}
                                                                    title="이 메시지에 답장"
                                                                    aria-label="답장"
                                                                >
                                                                    <Reply size={13} />
                                                                    <span>답장</span>
                                                                </button>
                                                            </>
                                                        )}
                                                        {isTeacher && (
                                                            <button
                                                                type="button"
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    setActiveActionMsgId(null);
                                                                    handleDeleteMessage(msg.id);
                                                                }}
                                                                className={styles.msgDeleteBtn}
                                                                title="메시지 삭제"
                                                                aria-label="삭제"
                                                            >
                                                                <Trash2 size={12} />
                                                                <span>삭제</span>
                                                            </button>
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                            <span className={styles.time}>
                                                {msg.createdAt
                                                    ?.toDate()
                                                    .toLocaleTimeString("ko-KR", {
                                                        hour: "2-digit",
                                                        minute: "2-digit",
                                                    })}
                                            </span>
                                        </div>
                                        {reactionEntries.length > 0 && (
                                            <div className={styles.reactionList}>
                                                {reactionEntries.map(([emoji, users]) => {
                                                    const reactedByMe =
                                                        !!user && users.includes(user.uid);
                                                    return (
                                                        <button
                                                            key={emoji}
                                                            type="button"
                                                            onClick={() =>
                                                                handleToggleReaction(msg, emoji)
                                                            }
                                                            className={`${styles.reactionPill} ${
                                                                reactedByMe
                                                                    ? styles.reactionPillActive
                                                                    : ""
                                                            }`}
                                                            title={
                                                                reactedByMe
                                                                    ? "눌러서 반응 취소"
                                                                    : "눌러서 함께 반응하기"
                                                            }
                                                            aria-pressed={reactedByMe}
                                                        >
                                                            <span>{emoji}</span>
                                                            <span className={styles.reactionCount}>
                                                                {users.length}
                                                            </span>
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                        </>
                    )}
                </div>

                {user ? (
                    <div className={styles.composerWrapper}>
                        {replyTarget && (
                            <div className={styles.replyPreviewBar} role="status">
                                <Reply size={16} className={styles.replyPreviewIcon} />
                                <div className={styles.replyPreviewContent}>
                                    <span className={styles.replyPreviewAuthor}>
                                        {replyTarget.userName}님에게 답장
                                    </span>
                                    <span className={styles.replyPreviewText}>
                                        {replyTarget.text}
                                    </span>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setReplyTarget(null)}
                                    className={styles.replyCancelBtn}
                                    aria-label="답장 취소"
                                    title="답장 취소"
                                >
                                    <X size={16} />
                                </button>
                            </div>
                        )}
                        <form onSubmit={handleSendMessage} className={styles.inputArea}>
                            <textarea
                                ref={inputRef}
                                rows={1}
                                value={newMessage}
                                onChange={(e) => setNewMessage(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.nativeEvent.isComposing) return;
                                    const isMobile =
                                        window.matchMedia("(max-width: 640px)").matches ||
                                        window.matchMedia("(pointer: coarse)").matches;
                                    if (!isMobile && e.key === "Enter" && !e.shiftKey) {
                                        e.preventDefault();
                                        void handleSendMessage();
                                    }
                                }}
                                placeholder={
                                    replyTarget
                                        ? `${replyTarget.userName}님에게 답장 내용을 입력하세요!`
                                        : "채팅 예절을 지키며 메시지를 보내 보세요!"
                                }
                                maxLength={500}
                                required
                            />
                            <button
                                type="submit"
                                className={styles.sendBtn}
                                disabled={!newMessage.trim() || isSending}
                                aria-label="메시지 보내기"
                            >
                                <Send size={20} />
                            </button>
                        </form>
                    </div>
                ) : (
                    <div className={styles.loginPromptBar}>
                        <span>메시지를 보내려면 로그인이 필요합니다.</span>
                        <button
                            type="button"
                            onClick={() => setIsAvatarModalOpen(true)}
                            className={styles.avatarPickTextBtn}
                        >
                            캐릭터 선택
                        </button>
                        <button
                            type="button"
                            onClick={handleOpenLoginModal}
                            className={styles.inlineLoginBtn}
                        >
                            <LogIn size={16} />
                            <span>로그인하기</span>
                        </button>
                    </div>
                )}
            </main>

            {isAvatarModalOpen && (
                <div
                    className={styles.modalOverlay}
                    onClick={() => setIsAvatarModalOpen(false)}
                >
                    <div
                        className={styles.avatarModal}
                        role="dialog"
                        aria-modal="true"
                        aria-label="프로필 캐릭터 선택"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className={styles.modalHeader}>
                            <h3>나만의 프로필 캐릭터 고르기</h3>
                            <button
                                type="button"
                                onClick={() => setIsAvatarModalOpen(false)}
                                className={styles.modalCloseBtn}
                                aria-label="닫기"
                            >
                                <X size={20} />
                            </button>
                        </div>
                        <div className={styles.avatarGrid}>
                            {avatarOptions.map((url, idx) => (
                                <button
                                    key={idx}
                                    type="button"
                                    onClick={() => handleSelectAvatar(url)}
                                    className={`${styles.avatarOptionBtn} ${
                                        (selectedAvatar || user?.photoURL) === url
                                            ? styles.selectedAvatarOption
                                            : ""
                                    }`}
                                    aria-label={`캐릭터 ${idx + 1} 선택`}
                                >
                                    <img
                                        src={url}
                                        alt={`avatar-${idx + 1}`}
                                        className={styles.avatarOptionImg}
                                    />
                                </button>
                            ))}
                        </div>
                        <p className={styles.modalTip}>마음에 드는 캐릭터를 클릭해 보세요! 💕</p>
                    </div>
                </div>
            )}

            {isLoginModalOpen && (
                <div
                    className={styles.modalOverlay}
                    onClick={() => setIsLoginModalOpen(false)}
                >
                    <div
                        className={styles.loginModal}
                        role="dialog"
                        aria-modal="true"
                        aria-label="로그인"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className={styles.modalHeader}>
                            <h3>{isSignUpMode ? "이메일 회원가입" : "5학년 1반 오픈채팅 로그인"}</h3>
                            <button
                                type="button"
                                onClick={() => setIsLoginModalOpen(false)}
                                className={styles.modalCloseBtn}
                                aria-label="닫기"
                            >
                                <X size={20} />
                            </button>
                        </div>

                        <button
                            type="button"
                            onClick={handleGoogleLogin}
                            className={styles.googleLoginBtn}
                            disabled={isAuthSubmitting}
                        >
                            <img
                                src="https://www.gstatic.com/firebasejs/ui/2.0.0/images/auth/google.svg"
                                alt=""
                                width={20}
                                height={20}
                            />
                            <span>구글로 시작하기</span>
                        </button>

                        <div className={styles.authDivider}>
                            <span>또는 이메일로 계속하기</span>
                        </div>

                        <form onSubmit={handleEmailAuth} className={styles.emailAuthForm}>
                            <input
                                type="email"
                                placeholder="이메일 주소"
                                value={authEmail}
                                onChange={(e) => setAuthEmail(e.target.value)}
                                autoComplete="email"
                                required
                            />
                            <input
                                type="password"
                                placeholder="비밀번호"
                                value={authPassword}
                                onChange={(e) => setAuthPassword(e.target.value)}
                                autoComplete={isSignUpMode ? "new-password" : "current-password"}
                                required
                            />
                            {authError && (
                                <p className={styles.authErrorMsg} role="alert">
                                    {authError}
                                </p>
                            )}
                            <button
                                type="submit"
                                className={styles.emailSubmitBtn}
                                disabled={isAuthSubmitting}
                            >
                                {isAuthSubmitting
                                    ? "처리 중..."
                                    : isSignUpMode
                                    ? "회원가입하기"
                                    : "이메일로 로그인"}
                            </button>
                        </form>

                        <p className={styles.authToggleText}>
                            {isSignUpMode ? "이미 계정이 있으신가요?" : "처음 오셨나요?"}{" "}
                            <button
                                type="button"
                                className={styles.authToggleBtn}
                                onClick={() => {
                                    setIsSignUpMode(!isSignUpMode);
                                    setAuthError("");
                                }}
                            >
                                {isSignUpMode ? "로그인하기" : "회원가입하기"}
                            </button>
                        </p>
                    </div>
                </div>
            )}
        </div>
    );
}

"use client";

import { useState, useEffect, useRef } from "react";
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
} from "firebase/firestore";
import { toast } from "react-hot-toast";
import styles from "./page.module.css";
import { Send, User as UserIcon, Trash2, AlertTriangle, LogOut, LogIn } from "lucide-react";

interface ChatMessage {
    id: string;
    text: string;
    userId?: string;
    userName?: string;
    userPhoto?: string | null;
    createdAt?: Timestamp;
}

export default function Home() {
    const { user, loading, loginWithGoogle, logout } = useAuth();
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [newMessage, setNewMessage] = useState("");
    const [chatError, setChatError] = useState<"auth-required" | "error" | null>(null);
    const [isSending, setIsSending] = useState(false);
    const scrollRef = useRef<HTMLDivElement>(null);

    const isTeacher = user?.email?.toLowerCase() === "chaesang@korea.kr";

    useEffect(() => {
        if (loading) return;

        const q = query(
            collection(db, "chats"),
            orderBy("createdAt", "desc"),
            limit(50)
        );

        const unsubscribe = onSnapshot(
            q,
            (snapshot) => {
                const data = snapshot.docs.map((d) => ({
                    id: d.id,
                    ...(d.data() as Omit<ChatMessage, "id">),
                }));
                setMessages(data.reverse());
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
        if (scrollRef.current) {
            scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
        }
    }, [messages]);

    const handleSendMessage = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!user || !newMessage.trim() || isSending) return;

        setIsSending(true);
        try {
            await addDoc(collection(db, "chats"), {
                text: newMessage.trim(),
                userId: user.uid,
                userName: isTeacher
                    ? "선생님"
                    : user.displayName || user.email?.split("@")[0] || "익명",
                userPhoto: user.photoURL || null,
                createdAt: Timestamp.now(),
            });
            setNewMessage("");
        } catch (error) {
            console.error(error);
            toast.error("메시지 전송에 실패했습니다.");
        } finally {
            setIsSending(false);
        }
    };

    const handleDeleteMessage = async (msgId: string) => {
        if (!confirm("이 메시지를 삭제하시겠습니까?")) return;
        try {
            await deleteDoc(doc(db, "chats", msgId));
            toast.success("메시지가 삭제되었습니다.");
        } catch (error) {
            console.error("Delete error:", error);
            toast.error("메시지 삭제에 실패했습니다.");
        }
    };

    const handleGoogleLogin = async () => {
        try {
            await loginWithGoogle();
        } catch (error) {
            console.error("Login error:", error);
            toast.error("구글 로그인에 실패했습니다.");
        }
    };

    const formatSenderName = (name?: string) => {
        if (name === "선생님" || name === "chaesang") return "임채상 선생님";
        return `${name || "익명"} 친구`;
    };

    return (
        <div className={styles.container}>
            <header className={styles.header}>
                <div className={styles.headerTop}>
                    <h1 className={styles.title}>💬 5학년 1반 오픈채팅방</h1>
                    <div className={styles.authArea}>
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
                                onClick={handleGoogleLogin}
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
            </header>

            <main className={styles.chatWrapper}>
                <div className={styles.messageList} ref={scrollRef}>
                    {chatError === "auth-required" && !user ? (
                        <div className={styles.centerNotice}>
                            <p>대화 내용을 보거나 메시지를 보내려면 구글 계정으로 로그인해 주세요.</p>
                            <button
                                type="button"
                                onClick={handleGoogleLogin}
                                className={styles.inlineLoginBtn}
                            >
                                <LogIn size={18} />
                                <span>구글로 로그인하고 오픈채팅 참여하기</span>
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
                        messages.map((msg) => (
                            <div
                                key={msg.id}
                                className={`${styles.messageItem} ${
                                    msg.userId === user?.uid ? styles.myMessage : ""
                                }`}
                            >
                                <div className={styles.profile}>
                                    {msg.userPhoto ? (
                                        <img src={msg.userPhoto} alt="profile" />
                                    ) : (
                                        <div className={styles.avatarPlaceholder}>
                                            <UserIcon size={20} />
                                        </div>
                                    )}
                                </div>
                                <div className={styles.content}>
                                    <span className={styles.userName}>
                                        {formatSenderName(msg.userName)}
                                    </span>
                                    <div className={styles.bubble}>
                                        <p>{msg.text}</p>
                                        <span className={styles.time}>
                                            {msg.createdAt
                                                ?.toDate()
                                                .toLocaleTimeString("ko-KR", {
                                                    hour: "2-digit",
                                                    minute: "2-digit",
                                                })}
                                        </span>
                                        {isTeacher && (
                                            <button
                                                type="button"
                                                onClick={() => handleDeleteMessage(msg.id)}
                                                className={styles.msgDeleteBtn}
                                                title="메시지 삭제"
                                            >
                                                <Trash2 size={12} />
                                                <span>삭제</span>
                                            </button>
                                        )}
                                    </div>
                                </div>
                            </div>
                        ))
                    )}
                </div>

                {user ? (
                    <form onSubmit={handleSendMessage} className={styles.inputArea}>
                        <input
                            type="text"
                            value={newMessage}
                            onChange={(e) => setNewMessage(e.target.value)}
                            placeholder="채팅 예절을 지키며 메시지를 보내 보세요!"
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
                ) : (
                    <div className={styles.loginPromptBar}>
                        <span>메시지를 보내려면 로그인이 필요합니다.</span>
                        <button
                            type="button"
                            onClick={handleGoogleLogin}
                            className={styles.inlineLoginBtn}
                        >
                            <LogIn size={16} />
                            <span>구글 로그인</span>
                        </button>
                    </div>
                )}
            </main>
        </div>
    );
}

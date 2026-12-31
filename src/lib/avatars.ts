export const ANIMAL_EMOJIS = [
    "🐶", "🐱", "🐭", "🐹", "🐰", "🦊", "🐻", "🐼", "🐻‍❄️", "🐨",
    "🐯", "🦁", "🐮", "🐷", "🐸", "🐵", "🦍", "🦧", "🐥", "🦉",
    "🐺", "🐗", "🦝", "🦇", "🐙", "🦑", "🦀", "🐡", "🦥", "🦦",
    "🐝", "🐛", "🦋", "🐞", "🕷️", "🪲", "🦠", "🐍", "🦭", "🦚",
    "🐲", "🙈", "🙉", "🙊", "😺", "😸", "😹", "😻", "😼", "😽",
    "🙀", "😿", "😾", "🧸", "⛄", "👽", "👾", "🤖", "👻", "🤡",
] as const;

export const PASTEL_COLORS = [
    "fca5a5", "fdba74", "fcd34d", "fef08a", "d9f99d", "bbf7d0",
    "86efac", "5eead4", "7dd3fc", "93c5fd", "a5b4fc", "c4b5fd",
    "d8b4fe", "f0abfc", "f9a8d4", "fda4af",
] as const;

export const AVATAR_STORAGE_KEY = "grade5_class1_avatar";

export function generateAvatarUrl(emoji: string, color: string): string {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="50" fill="#${color}"/><text x="50" y="50" font-size="60" text-anchor="middle" dy=".35em">${emoji}</text></svg>`;
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export function getAvatarsForRole(isTeacher: boolean): string[] {
    const animalAvatars = ANIMAL_EMOJIS.map((emoji, idx) =>
        generateAvatarUrl(emoji, PASTEL_COLORS[idx % PASTEL_COLORS.length])
    );

    if (!isTeacher) return animalAvatars;

    return [
        generateAvatarUrl("👑", "fef08a"),
        generateAvatarUrl("👨‍🏫", "bfdbfe"),
        generateAvatarUrl("👩‍🏫", "fbcfe8"),
        generateAvatarUrl("🎓", "fed7aa"),
        generateAvatarUrl("🌟", "fef08a"),
        ...animalAvatars,
    ];
}

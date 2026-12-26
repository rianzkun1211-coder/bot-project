/** Tipe bersama untuk UI chat (dipakai page, MessageList, ChatInput). */

export type Message = {
  id?: string;
  role: "user" | "assistant";
  content: string;
  imageUrl?: string;
  createdAt?: string;
  isProactive?: boolean;
  failed?: boolean;
};

export type RelationshipBadge = {
  closeness: number;
  mood: string;
};

/** Satu baris riwayat yang siap dirender, lengkap dengan info pemisah hari. */
export type VisibleItem = {
  msg: Message;
  originalIndex: number;
  showDivider: boolean;
};

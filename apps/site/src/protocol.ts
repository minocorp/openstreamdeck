export type Grid = { columns: number; rows: number };
/** How a key looks. `children` holds the colours of the first keys in a folder. */
export type Face = { title: string; icon?: string; emoji?: string; color?: string; children?: (string | null)[] };

export type Role = "page" | "phone";
export type ToPhone = { type: "deck"; grid: Grid; faces: (Face | null)[] };
export type ToPage = { type: "press"; index: number };
export type Presence = { type: "joined" | "left" };
/** Sent right before the relay closes a connection, because the close itself can arrive seconds later. */
export type Closed = { type: "closed"; code: number };

/** Reasons the relay closes a connection. After these there is no point in trying again by itself. */
export const CLOSED = { noPage: 4404, replaced: 4409, expired: 4410, badMessage: 4413 } as const;

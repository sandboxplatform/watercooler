import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { RoomStore, SCHEMA_VERSION } from "../room-store";
import { MIGRATIONS } from "../room-schema";

/**
 * How the database gets from the shape an older build left to the shape this
 * one expects.
 *
 * It used to be a list of `ALTER TABLE` statements in a swallow-everything
 * try/catch, run on every open. That worked, and hid two things: a real
 * failure — a typo, a locked file, a full disk — looked exactly like the
 * ordinary case of the column already being there, and there was nowhere to
 * put a change that is not another column, because nothing recorded what
 * shape a database was in. Dropping the agents' tables — and, after them,
 * the chat log — is exactly such a change, and it is what the ladder was
 * built for.
 */

const ROOM = "migrating-room";

let dir: string;
let path: string;
let opened: RoomStore[] = [];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "watercooler-schema-"));
  path = join(dir, "room.sqlite");
  opened = [];
});

afterEach(() => {
  for (const store of opened) store.close();
  rmSync(dir, { recursive: true, force: true });
});

/** Open the store under test, and see that the file is let go afterwards. */
function open(file = path): RoomStore {
  const store = new RoomStore(file);
  opened.push(store);
  return store;
}

function versionOf(file: string): number {
  const db = new DatabaseSync(file);
  const row = db.prepare("PRAGMA user_version").get() as { user_version: number };
  db.close();
  return row.user_version;
}

function columnsOf(file: string, table: string): string[] {
  const db = new DatabaseSync(file);
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  db.close();
  return rows.map((r) => r.name);
}

function rowsIn(file: string, table: string): number {
  const db = new DatabaseSync(file);
  const row = db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number };
  db.close();
  return row.n;
}

function tablesOf(file: string): string[] {
  const db = new DatabaseSync(file);
  const rows = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as {
    name: string;
  }[];
  db.close();
  return rows.map((r) => r.name);
}

/**
 * A database as an older build left it: the agents' tables, the room's log
 * and the three tables nothing reads any more, at version 0 — with a room, a
 * seat, one line of chat and one setting already in them.
 */
function olderBuild(file: string) {
  const db = new DatabaseSync(file);
  db.exec(`
    CREATE TABLE rooms (
      slug               TEXT PRIMARY KEY,
      created_at         TEXT NOT NULL,
      active_session_key TEXT
    );
    CREATE TABLE messages (
      room        TEXT NOT NULL,
      message_id  TEXT NOT NULL,
      session_key TEXT,
      author_type TEXT NOT NULL,
      author      TEXT,
      created_at  TEXT NOT NULL,
      position    INTEGER NOT NULL,
      data        TEXT NOT NULL,
      PRIMARY KEY (room, message_id)
    );
    CREATE TABLE tasks (
      room         TEXT NOT NULL,
      task_id      TEXT NOT NULL,
      seat_id      TEXT,
      session_key  TEXT,
      status       TEXT,
      requested_by TEXT,
      created_at   TEXT NOT NULL,
      position     INTEGER NOT NULL,
      data         TEXT NOT NULL,
      PRIMARY KEY (room, task_id)
    );
    CREATE TABLE sessions (
      room        TEXT NOT NULL,
      session_key TEXT NOT NULL,
      updated_at  TEXT NOT NULL,
      position    INTEGER NOT NULL,
      data        TEXT NOT NULL,
      PRIMARY KEY (room, session_key)
    );
    CREATE TABLE players (
      id           TEXT NOT NULL,
      room         TEXT NOT NULL,
      display_name TEXT NOT NULL,
      sprite_key   TEXT,
      last_seen    TEXT NOT NULL,
      PRIMARY KEY (room, id)
    );
    CREATE TABLE seats (
      room       TEXT NOT NULL,
      seat_id    TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      data       TEXT NOT NULL,
      PRIMARY KEY (room, seat_id)
    );
    CREATE TABLE settings (
      key        TEXT PRIMARY KEY,
      value      TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE activity (
      room     TEXT NOT NULL,
      position INTEGER NOT NULL,
      at       TEXT NOT NULL,
      kind     TEXT NOT NULL,
      actor    TEXT NOT NULL,
      text     TEXT NOT NULL,
      detail   TEXT,
      PRIMARY KEY (room, position)
    );
  `);
  db.prepare("INSERT INTO rooms (slug, created_at) VALUES (?, ?)").run(
    ROOM,
    "2026-01-01T00:00:00.000Z",
  );
  db.prepare("INSERT INTO seats (room, seat_id, updated_at, data) VALUES (?, ?, ?, ?)").run(
    ROOM,
    "seat-0",
    "2026-01-01T00:00:00.000Z",
    JSON.stringify({ seatId: "seat-0", label: "Alice" }),
  );
  db.prepare("INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)").run(
    "trello-board",
    "abc123",
    "2026-01-01T00:00:00.000Z",
  );
  db.prepare(
    `INSERT INTO messages (room, message_id, author_type, created_at, position, data)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(
    ROOM,
    "said-1",
    "player",
    "2026-01-01T00:00:00.000Z",
    1,
    JSON.stringify({ id: "said-1", content: "morning" }),
  );
  db.close();
}

describe("a database this build has just made", () => {
  it("comes up at the version this build knows", () => {
    open();
    expect(versionOf(path)).toBe(SCHEMA_VERSION);
  });

  it("is left alone when opened again", () => {
    open();
    const first = versionOf(path);
    // The second open must find nothing to do; before the ladder, every
    // ALTER was attempted again on every open for ever.
    expect(() => open()).not.toThrow();
    expect(versionOf(path)).toBe(first);
  });

  it("is not given the tables of features that have gone", () => {
    open();
    const tables = tablesOf(path);
    expect(tables).not.toContain("tasks");
    expect(tables).not.toContain("sessions");
    expect(tables).not.toContain("activity");
    expect(tables).not.toContain("messages");
    expect(tables).not.toContain("rooms");
    expect(tables).not.toContain("players");
    expect(tables).not.toContain("seats");
  });
});

describe("a database an older build left behind", () => {
  it("climbs to the current version", () => {
    olderBuild(path);
    expect(versionOf(path)).toBe(0);

    open();

    expect(versionOf(path)).toBe(SCHEMA_VERSION);
  });

  it("loses the tables the agents used, and their indexes with them", () => {
    olderBuild(path);
    expect(tablesOf(path)).toContain("tasks");

    open();

    const tables = tablesOf(path);
    expect(tables).not.toContain("tasks");
    expect(tables).not.toContain("sessions");
    expect(tables).not.toContain("activity");
  });

  it("loses the chat log, remarks and all", () => {
    olderBuild(path);
    expect(rowsIn(path, "messages")).toBe(1);

    open();

    expect(tablesOf(path)).not.toContain("messages");
  });

  it("gains the tables it never had", () => {
    olderBuild(path);
    open();
    // Everything else in SCHEMA, which the older shape here has none of.
    expect(columnsOf(path, "accounts")).toContain("email");
    expect(columnsOf(path, "arcade_scores")).toContain("game");
  });

  /**
   * Written on every read and read by nothing, never written at all, and
   * describing desks no map has: none of the three had anything left to
   * say, and nothing in the database refers to a row of any of them.
   */
  it("loses the rooms, the players and the seats", () => {
    olderBuild(path);
    expect(tablesOf(path)).toContain("seats");

    open();

    const tables = tablesOf(path);
    expect(tables).not.toContain("rooms");
    expect(tables).not.toContain("players");
    expect(tables).not.toContain("seats");
  });

  it("keeps what was already in it", () => {
    olderBuild(path);

    const store = open();

    // A setting outlives every feature that has been taken out around it.
    expect(rowsIn(path, "settings")).toBe(1);
    expect(store.getSetting("trello-board")).toBe("abc123");
  });

  it("is usable the moment it is up", () => {
    olderBuild(path);
    const store = open();

    store.addStroke(ROOM, "s1", { id: "s1" });
    expect(store.listStrokes(ROOM)).toEqual([{ id: "s1" }]);
  });
});

/**
 * A guest keeps nothing, and what one kept before the rule goes with it —
 * or every badge and every kind of egg in the world would go on listing
 * people the world has decided not to remember.
 */
describe("a database holding what guests earned before they kept nothing", () => {
  /** The version just below the migration under test, found by its name. */
  const FORGET_THE_GUESTS = MIGRATIONS.findIndex((m) => m.name === "forget the guests");

  it("forgets the guests' badges, marks and eggs, and nobody else's", () => {
    // Everything up to the current version, then the rows, then back down to
    // the rung before this one so the next open climbs it with them in.
    const before = new RoomStore(path);
    before.awardBadge("coop", "walked-in", "Coop");
    before.mark("coop", "org:sandbox-erp");
    before.collectEgg("coop", "Coop", "jade", "coops-egg");
    before.close();
    const db = new DatabaseSync(path);
    db.exec(`
      INSERT INTO badges (person, code, name, earned_at)
        VALUES ('guest:ann', 'walked-in', 'Ann', '2026-01-01T00:00:00.000Z');
      INSERT INTO badge_marks (person, mark) VALUES ('guest:ann', 'org:mettara');
      INSERT INTO eggs (id, person, name, tier, found_at)
        VALUES ('anns-egg', 'guest:ann', 'Ann', 'rainbow', '2026-01-01T00:00:00.000Z');
      PRAGMA user_version = ${FORGET_THE_GUESTS};
    `);
    db.close();

    const store = open();

    expect(versionOf(path)).toBe(SCHEMA_VERSION);
    expect(store.listBadges().map((b) => b.person)).toEqual(["coop"]);
    expect(store.countMarks("guest:ann", "org:")).toBe(0);
    expect(store.countMarks("coop", "org:")).toBe(1);
    expect(store.eggTallies().map((t) => t.person)).toEqual(["coop"]);
  });
});

/**
 * The lab is gone, and a visit to it must not stand in for a building
 * somebody has yet to walk into on the way to the badge for all of them.
 */
describe("a database holding visits to the lab", () => {
  const FORGET_THE_LAB = MIGRATIONS.findIndex((m) => m.name === "forget the lab");

  it("forgets the lab and keeps every other visit", () => {
    const before = new RoomStore(path);
    before.mark("coop", "org:mettara");
    before.mark("coop", "org:sandbox-erp");
    before.close();
    const db = new DatabaseSync(path);
    db.exec(`PRAGMA user_version = ${FORGET_THE_LAB}`);
    db.close();

    const store = open();

    expect(versionOf(path)).toBe(SCHEMA_VERSION);
    expect(store.countMarks("coop", "org:")).toBe(1);
  });
});

describe("a database from a build that has not been written yet", () => {
  it("is refused rather than written to", () => {
    open();
    const db = new DatabaseSync(path);
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION + 5}`);
    db.close();

    // Rolling a build back is fair in an emergency; this one cannot know
    // whether it can still write the newer shape, so it says so instead of
    // guessing.
    expect(() => new RoomStore(path)).toThrow(/schema/i);
    expect(() => new RoomStore(path)).toThrow(String(SCHEMA_VERSION + 5));
  });

  it("leaves the version alone when it refuses", () => {
    open();
    const db = new DatabaseSync(path);
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION + 5}`);
    db.close();

    expect(() => new RoomStore(path)).toThrow();
    expect(versionOf(path)).toBe(SCHEMA_VERSION + 5);
  });
});

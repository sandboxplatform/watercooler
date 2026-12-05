import { describe, expect, it } from "vitest";
import {
  AGENTS_FLOOR,
  PEOPLE_FLOOR,
  addressFromLocation,
  describeFloor,
  elevatorStops,
  floorUrl,
  cubiclesAt,
  cubiclesOn,
  mapFileFor,
  occupantsOf,
  peopleAt,
  roomForFloor,
  LIFT_REACH,
  LIFT_REFUSAL,
  PRIVATE_LIFTS,
  liftIsPrivate,
  mayEnterRoom,
  mayRideLift,
  OPERATIONS_FLOOR,
  floorTitle,
  landsOutside,
  OUTSIDE_PATH,
  operationsMapFile,
  LOBBY,
  widestRoom,
  type Floor,
} from "./floors";
import {
  TENANTS,
  furnishedLobby,
  hasFloors,
  hasOperationsFloor,
  hasProjectFlow,
  lobbyFurnishing,
  operationsBoards,
  operationsRoomCount,
  projectBoardAt,
  projectBoards,
  tenantFor,
} from "./tenants";
import { CAST } from "./cast";
import { MAX_DESKS } from "./desks";
import { MIN_CUBICLES } from "../map/cubicles";
import { roomFromLocation } from "../rooms";
import type { AccessIdentity } from "../identity";
import { existsSync, readFileSync } from "fs";
import { join } from "path";

const castle = TENANTS[0];

describe("addresses", () => {
  it("reads the lobby and the floors from the path", () => {
    expect(addressFromLocation({ pathname: `/r/${castle.slug}` })).toEqual({
      tenant: castle,
      floor: { kind: "lobby" },
    });
    expect(addressFromLocation({ pathname: `/r/${castle.slug}/floor/2` })).toEqual({
      tenant: castle,
      floor: AGENTS_FLOOR,
    });
  });

  it("is nowhere for the bare app, an unknown building, or a floor that does not exist", () => {
    expect(addressFromLocation({ pathname: "/" })).toBeNull();
    expect(addressFromLocation({ pathname: "/r/somewhere-else" })).toBeNull();
    expect(addressFromLocation({ pathname: `/r/${castle.slug}/floor/7` })).toBeNull();
  });

  it("round-trips through the URL, and the room the socket joins agrees", () => {
    const url = floorUrl(castle, PEOPLE_FLOOR, "elevator");
    expect(url).toBe(`/r/${castle.slug}/floor/1?via=elevator`);
    const pathname = url.split("?")[0];
    expect(addressFromLocation({ pathname })!.floor).toEqual(PEOPLE_FLOOR);
    expect(roomFromLocation({ pathname, search: "" })).toBe(roomForFloor(castle, PEOPLE_FLOOR));
    expect(roomForFloor(castle, { kind: "lobby" })).toBe(castle.slug);
  });
});

describe("the lift", () => {
  it("lists every floor of the building, with who is on each", () => {
    const stops = elevatorStops({ tenant: castle, floor: { kind: "lobby" } });
    expect(stops.map((s) => s.label)).toEqual([
      "Lobby",
      "Floor 1 · People",
      "Floor 2 · Agents",
      "Floor 3 · Operations",
    ]);
    expect(stops[1].names).toEqual(["Hunter"]);
    expect(stops[2].names).toEqual(["Yoshi", "Yash"]);
    // Nobody sits on the Operations floor; the boards are what it is for.
    expect(stops[3].names).toEqual([]);
    expect(stops.map((s) => s.here)).toEqual([true, false, false, false]);
    expect(stops[2].url).toBe(`/r/${castle.slug}/floor/2?via=elevator`);
  });

  /** Most buildings have no third floor, and their lift stops at two. */
  it("stops at the agents' floor in a building with no boards", () => {
    const sales = TENANTS.find((t) => t.slug === "homestar-sales")!;
    const stops = elevatorStops({ tenant: sales, floor: { kind: "lobby" } });
    expect(stops.map((s) => s.label)).toEqual(["Lobby", "Floor 1 · People", "Floor 2 · Agents"]);
  });

  it("has nobody on the agents' floor of a building with no agents", () => {
    const finance = TENANTS.find((t) => t.slug === "homestar-finance")!;
    const stops = elevatorStops({ tenant: finance, floor: { kind: "lobby" } });
    expect(stops[2].names).toEqual([]);
  });

  it("draws each room from the right map: a game lobby its own, premises their own, the rest shared", () => {
    // By slug rather than by index. It was by index, and the four shops that
    // went in west of Blockhouse moved the one that stood for "a lobby with
    // nothing in it" out from under it — so the assertion was suddenly about
    // Targetts' warehouse and said only that it was not `lobby.json`.
    const room = (slug: string) => mapFileFor({ tenant: tenantFor(slug)!, floor: LOBBY });
    expect(room("castle-atlantic")).toBe("/maps/lobby-castle-atlantic.json");
    expect(room("chester-warehouse")).toBe("/maps/room-chester-warehouse.json");
    expect(room("targetts-store")).toBe("/maps/room-targetts-store.json");
    expect(room("homestar-sales")).toBe("/maps/lobby.json");
  });

  it("knows which floor you are on", () => {
    const stops = elevatorStops({ tenant: castle, floor: PEOPLE_FLOOR });
    expect(stops.map((s) => s.here)).toEqual([false, true, false, false]);
  });
});

describe("desks", () => {
  it("seat the people on Floor 1 and the agents on Floor 2, in order", () => {
    expect(occupantsOf(castle, PEOPLE_FLOOR)).toEqual([{ id: "hunter", name: "Hunter" }]);
    expect(occupantsOf(castle, AGENTS_FLOOR)).toEqual([
      { id: "yoshi", name: "Yoshi" },
      { id: "yash", name: "Yash" },
    ]);
    expect(occupantsOf(castle, { kind: "lobby" })).toEqual([]);
  });

  /**
   * The whole of why the desks came off the cast. The register they replaced
   * was keyed on an id minted into a browser's localStorage, so one person
   * who had walked in from two browsers was two people with two desks, and
   * Sandbox ERP's floor ended up with seventeen Coops on it.
   */
  it("gives everybody who works somewhere exactly one desk in the world", () => {
    const desks = TENANTS.flatMap((t) => peopleAt(t.slug).map((who) => who.id));
    expect(new Set(desks).size).toBe(desks.length);
    for (const who of CAST) {
      const mine = desks.filter((id) => id === who.id);
      expect(mine).toHaveLength(who.kind === "person" && who.org ? 1 : 0);
    }
  });

  /**
   * And nobody else, which is the half that makes a guest a guest: a desk
   * stands for somebody the cast names, and a name typed on the shared code
   * is nobody the cast names. It used to be otherwise — every browser that
   * walked in registered one — which is how the floor filled with Coops.
   */
  it("gives a desk to nobody the cast does not name, so never to a guest", () => {
    const desks = TENANTS.flatMap((t) => peopleAt(t.slug).map((who) => who.id));
    const people = new Set(CAST.filter((who) => who.kind === "person").map((who) => who.id));
    expect(desks.filter((id) => !people.has(id))).toEqual([]);
  });

  /**
   * A campus is several buildings and a person works for the organisation,
   * so Campbell's desk is in the first of Homestar's blocks rather than in
   * every one of them. One building's floor is where to look for him.
   */
  it("puts a campus's people in one of its buildings, not in each", () => {
    expect(peopleAt("homestar-sales").map((p) => p.name)).toEqual(["Campbell"]);
    expect(peopleAt("homestar-finance")).toEqual([]);
    expect(peopleAt("homestar-operations")).toEqual([]);
    // A store has no floors, so nobody's desk can stand in one.
    expect(peopleAt("homestar-store")).toEqual([]);
  });

  it("has a slot for everybody on the busiest floor", () => {
    for (const tenant of TENANTS)
      expect(peopleAt(tenant.slug).length).toBeLessThanOrEqual(MAX_DESKS);
  });
});

describe("the top bar and the maps", () => {
  it("describes a floor", () => {
    expect(describeFloor({ tenant: castle, floor: { kind: "lobby" } })).toBe("Lobby");
    expect(describeFloor({ tenant: castle, floor: AGENTS_FLOOR })).toBe("Floor 2 · Agents");
  });

  it("draws each floor from its own map", () => {
    expect(mapFileFor(null)).toBe("/maps/office3.json");
    expect(mapFileFor({ tenant: castle, floor: { kind: "lobby" } })).toBe(
      "/maps/lobby-castle-atlantic.json",
    );
    // Hunter has a desk at Castle Atlantic, so its People floor is a bank
    // of cubicles — four of them, which is the fewest a floor is drawn
    // with, three of them spare. The agents' floor above it is still the
    // plain rectangle, and so is a People floor in a building nobody has a
    // desk in.
    expect(mapFileFor({ tenant: castle, floor: PEOPLE_FLOOR })).toBe("/maps/floor-cubicles-4.json");
    expect(mapFileFor({ tenant: castle, floor: AGENTS_FLOOR })).toBe("/maps/floor.json");
    const island = tenantFor("apeiron-media")!;
    expect(peopleAt(island.slug)).toEqual([]);
    expect(mapFileFor({ tenant: island, floor: PEOPLE_FLOOR })).toBe("/maps/floor.json");
  });

  /**
   * The bank is as long as the people in it, and never shorter than a floor
   * is worth walking along — see `MIN_CUBICLES`. Sandbox ERP's five have a
   * cubicle each; Castle Atlantic's one has a floor of four with three
   * spares, because the alternative is a floor eight columns wide with no
   * room under it for the two rooms.
   */
  it("gives a cubicle to each person, and never draws fewer than four", () => {
    const erp = tenantFor("sandbox-erp")!;
    expect(peopleAt(erp.slug)).toHaveLength(5);
    expect(cubiclesAt(erp)).toBe(5);
    expect(cubiclesOn({ tenant: erp, floor: PEOPLE_FLOOR })).toBe(5);

    expect(peopleAt(castle.slug)).toHaveLength(1);
    expect(cubiclesAt(castle)).toBe(MIN_CUBICLES);

    // Only Floor 1 is a bank of them: Floor 2 is the residents' desks and
    // Floor 3 is the corridor of rooms.
    expect(cubiclesOn({ tenant: erp, floor: AGENTS_FLOOR })).toBe(0);
    expect(cubiclesOn({ tenant: erp, floor: OPERATIONS_FLOOR })).toBe(0);
    expect(cubiclesOn({ tenant: erp, floor: LOBBY })).toBe(0);
  });

  it("draws no bank at all where nobody has a desk", () => {
    for (const tenant of TENANTS.filter(hasFloors)) {
      expect(cubiclesAt(tenant) > 0, tenant.slug).toBe(peopleAt(tenant.slug).length > 0);
    }
  });
});

describe("who may ride the lift", () => {
  /**
   * The whole rule as a table, because it is four different shapes of answer
   * and each one is a decision somebody made rather than a consequence of
   * the others: every lift, one lift, no lift, and the public's.
   */
  const LIFTS = ["sandbox-erp", "castle-atlantic", "homestar-sales", "chester-store"] as const;
  const EXPECTED: Record<AccessIdentity, readonly boolean[]> = {
    //          sandbox  castle  homestar  chester
    coop: [true, true, true, true],
    rob: [true, true, true, true],
    hunter: [false, true, false, false],
    nathan: [true, false, false, false],
    sara: [true, false, false, false],
    andrew: [true, false, false, false],
    campbell: [false, false, true, false],
    // A friend, so no reach of his own: the buildings decide, exactly as
    // they do for a visitor.
    nick: [false, false, true, true],
    visitor: [false, false, true, true],
  };

  // A Record over the union, so a new identity is a type error here rather
  // than a person nobody thought about being handed the public's lifts.
  for (const identity of Object.keys(EXPECTED) as AccessIdentity[]) {
    const answers = EXPECTED[identity];
    it(`carries ${identity} in ${answers.filter(Boolean).length} of the four`, () => {
      LIFTS.forEach((building, i) => {
        expect(mayRideLift(building, identity), `${identity} at ${building}`).toBe(answers[i]);
      });
    });
  }

  /** "All the elevators" has to keep meaning all of them. */
  it("carries Coop and Rob up in a building nobody has made private yet", () => {
    expect(mayRideLift("a-building-nobody-has-built-yet", "coop")).toBe(true);
    expect(mayRideLift("a-building-nobody-has-built-yet", "rob")).toBe(true);
  });

  /**
   * The difference between an empty reach and no reach at all. Nobody holds
   * an empty list today — Campbell had one until he went to work at Homestar
   * — but the two answers have to stay apart, because the tempting way to
   * read this table is `if (!reach)`, which hands an empty list every lift
   * the building is willing to open. So one is lent out for the length of
   * the assertion rather than left untested until it next matters.
   */
  it("keeps an empty reach apart from no reach at all", () => {
    const reach = LIFT_REACH as Record<string, "every" | readonly string[] | undefined>;
    expect(reach.nick).toBeUndefined();
    try {
      reach.nick = [];
      expect(mayRideLift("a-building-nobody-has-built-yet", "nick")).toBe(false);
    } finally {
      delete reach.nick;
    }
    expect(mayRideLift("a-building-nobody-has-built-yet", "visitor")).toBe(true);
  });

  /** Everybody who rides one building's lift and no other. */
  it("holds a person to their own building", () => {
    expect(LIFT_REACH.hunter).toEqual(["castle-atlantic"]);
    expect(mayRideLift("sandbox-erp", "hunter")).toBe(false);
    for (const who of ["nathan", "sara", "andrew"] as const) {
      expect(LIFT_REACH[who], who).toEqual(["sandbox-erp"]);
      expect(mayRideLift("castle-atlantic", who), who).toBe(false);
    }
  });

  /**
   * Campbell's is a campus, so his reach is its buildings rather than its
   * name: a room slug is what this is asked about, and `homestar` is no
   * room. Only the three with floors — the store, the warehouse and the
   * field crew have no lift to ride.
   */
  it("carries Campbell up in every Homestar building that has floors", () => {
    for (const building of ["homestar-sales", "homestar-finance", "homestar-operations"]) {
      expect(mayRideLift(building, "campbell"), building).toBe(true);
    }
    expect(mayRideLift("homestar", "campbell")).toBe(false);
  });

  it("knows which buildings are private", () => {
    expect(liftIsPrivate("sandbox-erp")).toBe(true);
    expect(liftIsPrivate("castle-atlantic")).toBe(true);
    expect(liftIsPrivate("homestar-sales")).toBe(false);
    expect([...PRIVATE_LIFTS].sort()).toEqual(["castle-atlantic", "sandbox-erp"]);
  });

  it("has a line to say", () => {
    expect(LIFT_REFUSAL).toBe("Thou shall not pass!");
  });
});

describe("who may be in a room", () => {
  /** The same rule, asked of a room slug, which is what the socket has. */
  it("keeps a visitor off every floor of a private building", () => {
    for (const building of ["sandbox-erp", "castle-atlantic"]) {
      for (const level of [1, 2, 3]) {
        expect(mayEnterRoom(`${building}-floor-${level}`, "visitor"), building).toBe(false);
      }
    }
  });

  it("asks the same question of a room slug, which is what the socket has", () => {
    expect(mayEnterRoom("sandbox-erp-floor-2", "coop")).toBe(true);
    expect(mayEnterRoom("sandbox-erp-floor-2", "rob")).toBe(true);
    // Not Hunter: he works at Castle Atlantic, and his own floors are there.
    expect(mayEnterRoom("sandbox-erp-floor-2", "hunter")).toBe(false);
    expect(mayEnterRoom("castle-atlantic-floor-2", "hunter")).toBe(true);
    // Campbell works at Homestar, so its floors are his and nobody else's
    // are — a campus is buildings, which is what the slug carries.
    expect(mayEnterRoom("homestar-sales-floor-1", "campbell")).toBe(true);
    expect(mayEnterRoom("castle-atlantic-floor-2", "campbell")).toBe(false);
    // But a lobby, the world map and a campus are still everyone's.
    expect(mayEnterRoom("castle-atlantic", "campbell")).toBe(true);
    expect(mayEnterRoom("world", "campbell")).toBe(true);
    // Nick has no reach of his own, so the buildings answer for him exactly
    // as they do for a visitor: the public floors, and not the private ones.
    expect(mayEnterRoom("sandbox-erp-floor-2", "nick")).toBe(false);
    expect(mayEnterRoom("homestar-sales-floor-1", "nick")).toBe(true);
  });

  /**
   * The lobby stays public — a visitor may walk in and talk to whoever is
   * there. It is the floors above that are shut.
   */
  it("leaves the lobby open to everyone", () => {
    expect(mayEnterRoom("sandbox-erp", "visitor")).toBe(true);
    expect(mayEnterRoom("castle-atlantic", "visitor")).toBe(true);
  });

  it("leaves the outdoors and every other room open", () => {
    expect(mayEnterRoom("world", "visitor")).toBe(true);
    expect(mayEnterRoom("campus-homestar", "visitor")).toBe(true);
    expect(mayEnterRoom("homestar-sales-floor-2", "visitor")).toBe(true);
    expect(mayEnterRoom("chester-warehouse", "visitor")).toBe(true);
  });

  /** The room a floor actually uses, so the rule cannot miss by a name. */
  it("agrees with the slug the floor's room is kept under", () => {
    const erp = TENANTS.find((t) => t.slug === "sandbox-erp")!;
    expect(mayEnterRoom(roomForFloor(erp, AGENTS_FLOOR), "visitor")).toBe(false);
    expect(mayEnterRoom(roomForFloor(erp, PEOPLE_FLOOR), "visitor")).toBe(false);
    expect(mayEnterRoom(roomForFloor(erp, { kind: "lobby" }), "visitor")).toBe(true);
  });
});

describe("the Operations floor", () => {
  const erp = TENANTS.find((t) => t.slug === "sandbox-erp")!;

  it("is where a building's boards hang, and only buildings that name some have one", () => {
    expect(hasOperationsFloor(erp)).toBe(true);
    expect(hasOperationsFloor(castle)).toBe(true);
    expect(hasOperationsFloor(TENANTS.find((t) => t.slug === "homestar-sales")!)).toBe(false);
    // A store has no floors at all, so it cannot have this one.
    expect(hasOperationsFloor(TENANTS.find((t) => t.slug === "chester-store")!)).toBe(false);
  });

  it("gives Sandbox ERP both boards and Castle Atlantic the project board alone", () => {
    expect(operationsBoards(erp)).toEqual(["trello", "zoho"]);
    expect(operationsBoards(castle)).toEqual(["trello"]);
  });

  /**
   * Named by the shape rather than the building: the boards on the wall and
   * the number of rooms off the corridor. Two buildings running the same
   * boards with the same number of projects share a file; change either and
   * a new one is written, because both are in the name.
   */
  it("draws the floor the boards and the room count make", () => {
    const erpFile = mapFileFor({ tenant: erp, floor: OPERATIONS_FLOOR });
    const castleFile = mapFileFor({ tenant: castle, floor: OPERATIONS_FLOOR });
    // Sandbox ERP runs three boards, each in a room with a plate on its
    // wall — points of interest, and so part of the floor's shape.
    expect(erpFile).toBe(
      `/maps/floor-ops-trello-zoho-${operationsRoomCount(erp)}-flow${projectBoards(erp).length}.json`,
    );
    expect(castleFile).toBe(`/maps/floor-ops-trello-${operationsRoomCount(castle)}.json`);
    expect(erpFile).not.toBe(castleFile);
  });

  /**
   * Each project board takes a room and hangs a plate on its wall, so a
   * floor with three is not a floor with one: sharing a file would give one
   * building boards nobody can read, or the other plates with nothing
   * behind them.
   */
  it("draws a different floor for each number of project boards", () => {
    expect(hasProjectFlow(erp)).toBe(true);
    expect(hasProjectFlow(castle)).toBe(false);
    expect(operationsMapFile(["trello"], 4, 1)).not.toBe(operationsMapFile(["trello"], 4));
    expect(operationsMapFile(["trello"], 4, 3)).not.toBe(operationsMapFile(["trello"], 4, 1));
    // Which stages is read when the numbers are fetched, not when the map is
    // drawn — so the lanes a building names are none of the file name's
    // business.
    expect(projectBoardAt(erp, 1)?.lanes.length).toBe(5);
    expect(projectBoardAt(erp, 5)?.lanes.length).toBe(5);
    expect(projectBoardAt(erp, 6)).toBeNull();
  });

  /**
   * A board is a room. Castle Atlantic names none and still hangs one — the
   * office's pick, on the Operations wall, which is the wall as it was
   * before boards had rooms of their own.
   */
  it("gives every named board a room, and an unnamed building one", () => {
    // In the order their rooms run, which is outward from the lift:
    // Operations, then the wing west of it, then the lower rank east.
    expect(projectBoards(erp).map((board) => board.board)).toEqual([
      "Sandbox ERP",
      "Config App",
      "Settings App",
      "Hammer Time",
      "Reports App",
    ]);
    expect(projectBoards(castle)).toHaveLength(1);
    expect(projectBoards(castle)[0].board).toBe("");
    // And the floor grew to fit them: five boards want Operations, the two
    // rooms of the wing and two of the lower rank, so eight rooms at the
    // least — which is what `roomsForBoards` reads off the layout.
    expect(operationsRoomCount(erp)).toBeGreaterThanOrEqual(8);
  });

  /**
   * The room count is what makes the corridor longer, so it has to reach the
   * file name — two buildings with the same boards and different numbers of
   * projects are different floors.
   */
  it("counts Operations itself among the rooms", () => {
    expect(operationsRoomCount(erp)).toBeGreaterThan(1);
    expect(operationsRoomCount(null)).toBe(0);
    expect(operationsMapFile(["trello"], 4)).not.toBe(operationsMapFile(["trello"], 6));
  });

  it("is reachable by address only in a building that has one", () => {
    expect(addressFromLocation({ pathname: `/r/${castle.slug}/floor/3` })).toEqual({
      tenant: castle,
      floor: OPERATIONS_FLOOR,
    });
    expect(addressFromLocation({ pathname: "/r/homestar-sales/floor/3" })).toBeNull();
  });

  it("is called Operations", () => {
    expect(floorTitle(OPERATIONS_FLOOR)).toBe("Floor 3 · Operations");
  });
});

/**
 * Where a person lands when they arrive at the front door.
 *
 * The root is the default room, which is an office. A visitor has no
 * building, so being dropped inside one is being dropped in the one place
 * that is not theirs — they start outside instead, on the world map.
 */
const NO_BUILDING = false;
const HAS_BUILDING = true;

describe("landing outside", () => {
  it("sends somebody with nowhere of their own out to the world map", () => {
    // A visitor, and equally somebody named by their own code who works
    // nowhere yet: the caller asks the persona, and neither has a home.
    expect(landsOutside("/", NO_BUILDING)).toBe(true);
    expect(OUTSIDE_PATH).toBe("/world");
  });

  /** Their own code names their building, so the default room is not a stranger's. */
  it("leaves somebody with a building of their own where they asked to be", () => {
    expect(landsOutside("/", HAS_BUILDING)).toBe(false);
  });

  /**
   * Only the root. A lobby is public and a shared link has to work, so a
   * typed or pasted room URL opens that room whoever follows it.
   */
  it("does not touch any other path", () => {
    for (const path of [
      "/world",
      "/r/sandbox-erp",
      "/r/chester-store",
      "/campus/homestar",
      "/unlock",
      "/api/health",
    ]) {
      expect(landsOutside(path, NO_BUILDING), path).toBe(false);
    }
  });

  /** The world map is somewhere a visitor may actually be. */
  it("sends them somewhere they are allowed", () => {
    expect(mayEnterRoom(roomFromLocation({ pathname: OUTSIDE_PATH, search: "" }), "visitor")).toBe(
      true,
    );
  });
});

describe("every room's map is a map that exists", () => {
  /**
   * Reads `public/maps`, which is generated and committed, so this is the
   * one check that catches a building added without `pnpm build:map` — and
   * the one that would have caught a lobby declaring a game while the build
   * script's hand-written list knew nothing about it.
   *
   * Note it reads files at runtime, so `pnpm test:changed` will not select
   * it from a change to the tenant list alone. Run `pnpm test` after adding
   * a building.
   */
  const drawn = (path: string) => existsSync(join(process.cwd(), "public", path));

  /** Every room a person can stand in: each lobby, and the floors above it. */
  const everywhere = TENANTS.flatMap((tenant) => {
    const floors: Floor[] = [LOBBY];
    if (hasFloors(tenant)) {
      floors.push(PEOPLE_FLOOR, AGENTS_FLOOR);
      if (hasOperationsFloor(tenant)) floors.push(OPERATIONS_FLOOR);
    }
    return floors.map((floor) => ({ tenant, floor }));
  });

  it("covers every tenant", () => {
    // A guard on the guard: an empty list would pass every assertion below.
    expect(everywhere.length).toBeGreaterThanOrEqual(TENANTS.length);
  });

  it.each(everywhere)("draws $tenant.slug $floor.kind from a generated map", (address) => {
    const file = mapFileFor(address);
    expect(drawn(file), `${address.tenant.slug}: ${file}`).toBe(true);
  });

  it("draws the room with no address from one too", () => {
    expect(drawn(mapFileFor(null))).toBe(true);
  });

  /**
   * Every room's camera stops pulling back at the whole of the widest one,
   * so a room wider than `widestRoom` says is a room nobody can ever see
   * end to end — and one narrower than it is a stop past anything there is
   * to look at. Asked of the maps as drawn rather than of the arithmetic
   * that sized them, since the map is what the camera is pointed at.
   */
  it("knows how big the biggest of them is", () => {
    const TILE = 48;
    const sizes = [null, ...everywhere].map((address) => {
      const file = mapFileFor(address);
      const map = JSON.parse(readFileSync(join(process.cwd(), "public", file), "utf8")) as {
        width: number;
        height: number;
      };
      return { file, width: map.width * TILE, height: map.height * TILE };
    });
    const widest = widestRoom();
    for (const room of sizes) {
      expect(room.width, room.file).toBeLessThanOrEqual(widest.width);
      expect(room.height, room.file).toBeLessThanOrEqual(widest.height);
    }
    expect(Math.max(...sizes.map((room) => room.width))).toBe(widest.width);
    expect(Math.max(...sizes.map((room) => room.height))).toBe(widest.height);
  });
});

describe("how a lobby is furnished", () => {
  it("gives a furnished lobby its own map and the empty ones one between them", () => {
    const furnished = TENANTS.filter((t) => hasFloors(t) && furnishedLobby(t));
    const empty = TENANTS.filter((t) => hasFloors(t) && !furnishedLobby(t));

    expect(furnished.map((t) => t.slug)).toEqual([
      "castle-atlantic",
      "sandbox-erp",
      "homestar-operations",
      "apeiron-media",
    ]);
    for (const tenant of furnished) {
      expect(mapFileFor({ tenant, floor: LOBBY })).toBe(`/maps/lobby-${tenant.slug}.json`);
    }
    for (const tenant of empty) {
      expect(mapFileFor({ tenant, floor: LOBBY }), tenant.slug).toBe("/maps/lobby.json");
    }
  });

  it("carries Sandbox ERP's pinball machine and help desk, which used to live in the build script", () => {
    const erp = TENANTS.find((t) => t.slug === "sandbox-erp")!;
    expect(lobbyFurnishing(erp)).toEqual({ game: "pinball", helpDesk: true });
  });

  it("furnishes a lobby with one machine, whichever it is", () => {
    // An arcade game is a game like the other two, so it reaches
    // `buildOfficeSpec` the same way: nothing knows it is a cabinet.
    const ops = TENANTS.find((t) => t.slug === "homestar-operations")!;
    expect(lobbyFurnishing(ops)).toEqual({ game: "breakout", helpDesk: undefined });
  });

  it("counts a lobby furnished by anything in it, not only by a game", () => {
    expect(furnishedLobby({ slug: "x", org: "x", name: "X" })).toBe(false);
    expect(furnishedLobby({ slug: "x", org: "x", name: "X", game: "pong" })).toBe(true);
    expect(furnishedLobby({ slug: "x", org: "x", name: "X", game: "snake" })).toBe(true);
    expect(furnishedLobby({ slug: "x", org: "x", name: "X", helpDesk: true })).toBe(true);
  });
});

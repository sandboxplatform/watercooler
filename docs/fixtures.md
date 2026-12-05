# Fixtures

What you walk up to and press E at. Moved out of CLAUDE.md so it is read when the work needs it rather than in every session.

## Fixtures

The things in a room you walk up to and press E at — the boards, the games,
the support queue, the two sets of counts. One entry each in
`lib/fixtures.ts`: which points of
interest on the map are it, the art that stands on them, the sign above, how
close you have to be, what the prompt says, the `?<param>=1` that opens it
from anywhere, and the pair of events that open and close its panel.

It sits in `lib/` beside the event bus because **both layers read it**, and
that is the point — neither side writes down what the other emits:

| Who                        | Takes from it                                                                                                                                |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `systems/FixtureManager`   | Finds the points, stands the art, hangs the signs, prompts, emits the open event, and knows which panels are up so the character holds still |
| `usePanel` in `lib/hooks/` | Each panel's open event, close event and query parameter                                                                                     |

Adding something to walk up to is an entry there, its two events in
`lib/events.ts`, and a panel in `components/hud/` that calls
`usePanel("<id>")`. Nothing in `OfficeScene` changes.

A panel with any weight to it — a game, a canvas, a picker — is a **shell
and a body**: `lazyPanel(id, label, () => import("./XBody"))` in
`components/hud/lazy-panel.tsx` is the shell, always mounted, holding the
`usePanel` subscription; the body is fetched on the first open and passes
`initial: first` to `usePanel`, which replays the open event that caused the
load. Every panel is mounted in every room, and before this that meant every
game shipped in the page's first chunk. Anything that must work while the
panel is shut stays in the shell — the ping pong challenge toast is the
example.

**A fixture with several points says which one was pressed.** Usually it has
one, and where it has several they are several ways into the same panel — a
lobby's boards are one shared canvas, so it never mattered. An Operations
floor broke that: three project boards in three rooms are three different
boards. So every fixture's open event carries an optional **subject**, and
the subject is the **capture in the fixture's own `match`** — `"2"` off
`Project board 2` — which is one line in `FixtureManager` and no new
concept. `usePanel` hands it back beside `open`, set before the flag so a
panel's first render is already about the right thing. Null everywhere else,
including for a panel opened by its `?<param>=1` link, which names no point.

It was six hand-written copies of all of that — roughly 90 lines apiece
spread over four files — and the cost showed twice. The whiteboard and the
project board both claimed `?board=1`; every panel is mounted in every room,
so one parameter opened the two of them stacked on each other. And accepting
a ping pong challenge called the panel's own `setOpen(true)` without emitting
anything, so the office went on letting the character walk about behind a
live match. Both are the same mistake: a panel that knows how to show itself
but not how to say so. `usePanel` has no way to open a panel except the
event — `show()` emits it — which is why the hook is the fix rather than
tidier copies.

Nothing in the registry may import Phaser, which is what lets
`lib/__tests__/fixtures.test.ts` hold it to being coherent in the suite's
node environment: unique ids, unique parameters, an open event paired with
its close, an entry for every id in the union, and no point of interest
claimed by two fixtures. That last one is why the help desk's match is
anchored — the lobby's "Help desk counter" is a different thing in a
different room.

Escape closing a panel is the hook's, and off for the two that read their
own keys: the ping pong table backs out of a game to its menu before it
leaves the room, and the whiteboard swallows every key rather than only
that one. The arcade was the third until a cabinet became one game — with
no menu behind it there is nothing to back out to, so Escape leaves.

The boss's terminal was the one thing in a room that looked like a fixture
and was not — it hung off the corner of a seat rather than over anything,
and it existed to give work out. It is gone with the work, and so is the
menu that opened when you walked up to a worker: a worker has nothing to be
asked for, and a prompt that opens an empty menu is worse than no prompt.

## Doc, and the conversation that is gone

Doc used to be the one fixture that was a person: walk up to him, press E,
and a Mettara conversation opened in a frame over the room. Mettara is gone,
and so is everything that existed only for it — the embed and its token
route, the `frame-src` entry in the CSP, the `doc-chat` fixture, and the
machinery for a fixture anchored to somebody who moves (`person` on a
`FixtureSpec`, `systems/TalkTo`, the `talk` message, and the socket
feature that held a resident still while somebody had his window open).

Every fixture is a point of interest in the room's tiles again, so `match`
is required and `FixtureManager` is the only thing that reads them. Doc is
a resident like the others: he works Support, takes the air, and says his
line. A second fixture that is a person would bring the anchor back — the
history of how it worked is in git, from `5dee645` back.

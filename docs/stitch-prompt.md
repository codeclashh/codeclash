# Stitch prompts: Trivia Showdown

How to use:

1. Paste **Prompt 0** first and generate the home screen. Adjust until you like the look.
2. Paste the other prompts one at a time, in the same Stitch project. Mention the home screen as the style reference.
3. Change one or two things per follow-up message.

Parts marked **(needs backend)** show data the API does not return yet. Design them now, build them after the backend change.

---

## Prompt 0: design system and home (mobile and desktop)

```
Design "Trivia Showdown", a live multiplayer tech-trivia party game in the browser.
Friends compete on their phones while one person hosts on a big screen.
It must feel like a game show: fast, loud, competitive and fun.
It must NOT look like a school tool, admin dashboard or SaaS product.

VISUAL STYLE
- Dark stage: warm near-black background #141110, raised surfaces #241F1C.
- Primary orange #F97316 for the main action. Teal #2DD4BF for live status and timers.
- Four answer colours, always paired with a letter: A blue #3B82F6, B purple #A855F7,
  C amber #F59E0B, D pink #EC4899. Keep green and red only for correct and wrong,
  always with an icon.
- Headings in Space Grotesk, extra bold and large. Body in Inter. Scores and codes
  use tabular numbers.
- Chunky buttons with a solid bottom edge that press down on tap. 16px corners.
- Motion: score count-ups, tiles popping in, players bouncing into the lobby,
  confetti only on a win.
- Accessible contrast, visible focus states, tap targets of at least 48px.
- Do not copy the look of any existing quiz product.

WORDING
Say "host", "player", "deck" and "match". Never "teacher", "student", "class" or "lesson".

FIRST SCREEN: HOME (joining a match needs no account)
- Logo "Trivia Showdown".
- Biggest element: a 6-digit game code input with a "Join match" button.
- Two large cards: "Host a match" and "Play solo".
- Small links: "Leaderboard", "My decks".
- "Sign in with Google", needed to host, play solo, see the leaderboard or build decks.
```

---

## Prompt 1: join a match (mobile)

```
Same design system as the Trivia Showdown home screen. Mobile screen: join a match.
- Large 6-box numeric code input, prefilled when the player scanned a QR code.
- Nickname input, 1 to 32 characters.
- Full-width "I'm in" button.
- Error states shown inline: "Room not found" and "This lobby has closed".
No account, no password.
```

## Prompt 2: lobby, host and player

```
Same design system. Two screens for a match lobby.

HOST (desktop, readable from across a room): deck title, a huge 6-digit code, a large
QR code, a short join link, and nickname chips that pop in as players join, with a
player count. One big "Start match" button, disabled while nobody has joined.

PLAYER (mobile): "You're in!", own nickname highlighted, the other players as chips,
and a pulsing "Waiting for the host" message.
```

## Prompt 3: timed question, classic mode

```
Same design system. Two screens for a live timed question. Each question lasts 15 seconds.
A correct answer scores 100 points plus up to 50 for speed.

PLAYER (mobile): "Question 3 of 10", a countdown bar that turns red in the last 3 seconds,
the question text, and four large stacked answer tiles A to D. After tapping, the chosen
tile stays lit, the others fade, and it reads "Locked in". The answer cannot be changed.
Also show a "Time is up" state.

HOST (desktop): large question text, the four tiles, a big circular countdown, a small
side scoreboard, and a "Next question" button that reads "Finish match" on the last one.
```

## Prompt 4: answer reveal

The correct answer, pick counts, round points, streak and distance to the next rank work today in classic mode. The animated rank arrows need extra frontend work.

```
Same design system. The moment after a question closes.

PLAYER (mobile): a full-screen result. Correct: green, check icon, "+138", streak flame
"3 in a row", current rank and how far behind the player above. Wrong: red, cross icon,
the correct answer, "streak lost".

HOST (desktop): the four tiles with the correct one highlighted, a bar showing how many
players picked each, then the top 5 reordering with animated rank arrows.
```

## Prompt 5: Orbit Relay mode

```
Same design system with a space-race theme. In this mode every player moves through the
questions at their own pace, with no countdown.

PLAYER (mobile), three states:
1. "Waypoint 4 of 10" with the question and four answer tiles. Optional "Boost active" badge.
2. After a correct answer, choose one of two big cards: "Bank 2 stars" (safe) or
   "Charge: 4 stars if your next answer is right" (risk). The risk card is not offered
   on the last question.
3. "Flight complete, watch the others finish."

HOST (desktop): a full-width race track with one lane per player, a rocket positioned by
stars, "6/10 answered" per lane, and a "Finish match" button. Must stay readable with
30 players.
```

## Prompt 6: final results

```
Same design system. End of match.
A podium for 1st, 2nd and 3rd with nicknames and points, confetti, then the full ranking
below with the current player highlighted.
Host sees "Rematch", "Match recap" and "My decks". Player sees "Join the rematch" once
the host starts one, and "Join another match".
```

## Prompt 7: solo play and leaderboard

```
Same design system, mobile first. Two screens.

SOLO: current streak and session score at the top, a circular 15-second timer, the
question, four answer tiles, then a result strip "Correct! +132" or "Wrong" or
"Time's up", and a "Next question" button. Keys A to D and Enter work on desktop.

LEADERBOARD: top 10 players with rank, initials avatar, name and score. Gold, silver and
bronze treatment for the top three. Highlight "You". Include an empty state:
"No scores yet. Claim the top spot."
```

## Prompt 8: my decks and hosting setup

```
Same design system, desktop first. The player's own decks.
- Grid of deck cards: title, question count, "Draft" or "Published" tag.
- Published cards: "Host match" and "Challenge a friend". Draft cards: "Continue editing".
- Buttons at the top: "Generate a deck with AI" and "Build by hand", plus a "Match history" link.
- Empty state inviting the first deck.
- "Host match" opens a panel: pick a mode from two illustrated cards ("Classic: everyone
  answers together against the clock", "Orbit Relay: race at your own pace"), a
  number-of-questions stepper, and "Open lobby".
Do not add a delete button.
```

## Prompt 9: deck editor with AI generation

```
Same design system, desktop first. Deck editor. Calmer than the game screens, same brand.
- Deck title at the top.
- "Generate with AI" panel: a text box for source material (up to 12,000 characters),
  a difficulty field, a count from 1 to 10, "Generate" button, loading state, and error state.
- Question list. Each card: question text, four choices with a radio to mark the correct
  one, move up, move down, remove. AI-made cards also show an explanation, the quoted
  source line, and "Regenerate".
- Sticky bottom bar: "Add question", "Preview", "Save draft", "Publish".
- Message for a conflict: "This draft changed in another tab. Reopen it before saving."
```

## Prompt 10: match recap and friend challenge

```
Same design system. Two screens.

MATCH RECAP (desktop, host only): match title, mode and player count; per question a bar
chart of how many chose each option, the correct one marked, and the number who did not
answer; then an expandable row per player with their picks. A list view of past matches
shows title and mode. A challenge recap also shows a copyable share link.

FRIEND CHALLENGE (mobile): opened from a shared link. Start screen with deck title,
question count, "No time limit" and a nickname field. Then one question at a time with
four answer tiles. End screen: "You got 7 of 10".
```

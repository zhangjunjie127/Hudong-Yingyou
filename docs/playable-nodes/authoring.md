# Authoring

This document describes what creating a Playable Nodes project feels like. The
Runtime contract is described separately; this document is about the editor.

It uses the editor's words: a node is a **Scene**, a Signal with its edge is
an **Exit**, the Entry Node is the **Start**, and a Preset is a
**Template**, and Project State is the **Variables**
([Variables](#variables)). The engine
term follows in parentheses where it matters; code, schemas, and tools keep
the engine terms ([vocabulary](README.md#vocabulary)).

## Principle

> The author describes. The Agent builds. The author sees it live.

Every authoring surface is designed around that loop. Editing code by hand is
possible, but it is an escape hatch that most authors never open, and no
normal task should require it.

The editor also reuses the parts of the current Interactive Story editor that
already work well. The redesign removes node-type-specific forms; it does not
replace the whole interface.

## Workspace

The workspace keeps the current Interactive Story layout:

```text
┌──────────────────────────────────────────────────────────────┐
│ Header: Project ▾ · Back           Playtest · chat · Export  │
├───────────────┬──────────────────────────────────────────────┤
│               │                                              │
│  Chat with    │   Story (the flow canvas)                    │
│  the Agent    │     or                                       │
│  (left/right, │   Scene Workbench (opened from a Scene)      │
│  collapsible) │                                              │
│               │                                              │
└───────────────┴──────────────────────────────────────────────┘
```

- The chat panel keeps its existing placement preference and collapse
  behavior.
- **Shape it together** starts an Agent conversation to explore the screenplay
  brief. The Agent is asked to use a question card with two or three suggestions
  and a custom answer, then summarize the requirements and wait for confirmation
  before creating anything. Unfinished answers from the earlier guide are included.
- On desktop, drag the dividers between Chat, Screenplay, Story Tree, and the
  canvas with the primary mouse button to adjust their widths. Default widths
  are unchanged; minimum widths keep the panes and canvas usable. Width
  preferences are stored locally, not in project data. Double-click a divider
  to reset it, or focus it and use the left/right arrow keys to adjust it.
  Dragging the Story Tree/canvas divider changes only the Story Tree and canvas:
  Screenplay keeps its width. The divider stops at the Story Tree's minimum width
  instead of squeezing Screenplay. Screenplay has its own divider and saved width.
- Maximize Screenplay from its header to fill the workspace area beside the
  chat, temporarily hiding the canvas. Restoring the split view brings back the
  saved Screenplay width and Story Tree state.
- The main area shows either the **Story** tab, the flow canvas, or the
  Workbench of one Scene, with a breadcrumb (`Story › Case archive`) to
  return. The tab is named for the whole story it shows, not for one Scene.
- The editor header holds **Story variables**, **Project settings**, and
  **Phone playtest**. **Story variables** opens the project State editor;
  **Project settings** holds **Screen size** and **Export**. The **Back** arrow
  returns to the page used to open the project, retaining
  project-list filters, search, and sorting. Opening a project link directly
  uses **Projects** as the return destination. **Phone playtest** opens the real
  Runtime; the chat toggle and **Export** follow it.
- In **Project settings → Export**, choose **Web playtest (ZIP)** and export
  the selected format. Share the entire archive, not just `index.html`.
  On Windows, extract it and double-click `start-game.bat` to open the story
  in the default browser without the editor. Videos, playback controls and
  interactive branches are included. Unconnected exits remain unconnected.
- **Full walkthrough (MP4)** renders a non-interactive video locally in a
  browser with H.264 and AAC encoding. It uses the project aspect ratio,
  original backdrop audio, and each control's own feedback without a pointer
  overlay. It reads the original videos, sizes the movie to the largest visible
  source crop or the project viewport, and requests the highest H.264 precision
  available. This is a re-encoded MP4, not a lossless copy. Moving scenes keep
  the source frame timing, including mixed frame rates. The background pauses
  while a gesture is demonstrated. Choose a file, leave
  the tab open until rendering finishes, or cancel the export.
  It starts at the entry Scene, visits failed branches first, then cuts back
  to the choice without replaying the lead-in. Shared continuations play once.
  For unlabeled alternatives, shorter branches come first, with graph order
  breaking ties. Disconnected Scenes, navigation shortcuts and unavailable
  save actions are excluded. This follows authored controls and connections,
  not arbitrary custom JavaScript branching or player saves.
- **Export project** downloads the editable project: its source files without
  `node_modules/` or hidden folders such as `.data/` and `.ohmygame/`, with
  each Library asset copied to `assets/library/` and `graph.json` pointing at
  the copy. Copied filenames avoid collisions between letter case variants
  and canonically equivalent Unicode spellings, so extracting on Windows
  or macOS preserves distinct Library assets.
  Choosing the unzipped folder in **New project** opens the same
  project on another computer.
- The export options also include a PICO WebXR/PWA ZIP. Host the extracted
  website over HTTPS, then open it in PICO Browser. Install it as an app if the
  headset offers that option; otherwise launch it in the browser. It is not an
  Android APK; videos are loaded on demand and are not cached for offline playback.
- **PICO install package (APK)** embeds the playable website and its media in a
  debug-signed Android package. Install it on the headset and launch it to start
  PICO Browser against a loopback server inside the app; media is served on
  demand with byte-range support. This requires an Android SDK Platform 34,
  Build Tools 36.0.0, Gradle 8.2.1, and Java 17 or newer to export. It is a
  PICO Browser/WebXR launcher, not a native Unity/OpenXR application. Browser
  availability and WebXR playback still need to be verified on the target headset.
  In VR, controller or gaze rays hover interactive elements; selecting an
  element activates its connected Exit.
- **General Android installer (APK)** is a separate Android WebView app for
  regular Android phones; it does not launch PICO Browser. This export is
  currently paused until the Android build environment can be prepared
  automatically.

### Source files

The **Code** tab is always available beside **Story** and **Design**. It shows
the project's files and their contents. Scene cards use readable names.

## Flow canvas

The canvas answers one question: how can the player move through the
project?

Each Scene card shows:

- the Scene's configured background image or video, or its title when no Scene
  media is available; button and interaction images are not used as the backdrop;
- the default appearance of its connected choice buttons, including their
  current normal-state image assets;
- the Scene title;
- one output port per Exit, labeled with the Exit name (Signal label) and,
  when the Exit depends on progress, its condition in small text
  ([Variables](#variables));
- a **Start** badge on the Scene the player starts in (**Set as Start**
  moves it);
- an **Ending** badge on a Scene the [Story map](#story-map) counts as an
  ending, or **Off map** on one it leaves out;
- an issue marker when the Scene fails to build, emits an undeclared Signal,
  or has an Exit that goes nowhere.

Video cards load only while visible. Hover over a card to play its muted
preview. Opening a Scene stops the canvas videos so they do not compete
with the Workbench for bandwidth.

The canvas shows only Scenes. A top bar shown on several Scenes adds its
Exits to each of those Scene cards; there is no separate card for it.

A connection links an Exit port to a target Scene. Exits with **Allow Back**
(`push` edges) are drawn differently from ordinary ones (`replace`), with a
**↩ Back** label.

Connections always leave an Exit on the right of its Scene and enter the
target on the left. An Exit marked **Navigation** is a way around the game
rather than a step in the story, such as a **Home** Exit on many Scenes. It
has no line; its Exit row names the target instead, such as `→ Platform`.
It only changes how the canvas draws the connection, never where the Exit
goes.

Clicking a line, or the target an Exit row names, selects the connection;
Delete removes it, and dragging from the Exit again points it elsewhere.
There is no connection panel. **Allow Back** and **Navigation** are the
Agent's to set: the author asks for them in their own words ("let Archive
open the case archive with Back allowed"), and the Agent marks Exits that
come from a shared component, such as Home, as Navigation.

The canvas keeps the current editor's mature interactions: Add Scene menu,
context menu, selection, alignment guides, copy and paste, zoom controls,
and fit view.

Select one or more Scenes, then press Ctrl+C and Ctrl+V (Command+C and
Command+V on macOS). You can paste immediately: the canvas waits for the
selected Scenes' files and copies connections within the selection.

Connecting can happen two ways, and both produce the same edges:

- drag from an Exit port to a Scene;
- ask the Agent, for example "connect Start to the lobby, and let Archive
  open the case archive with Back allowed".

### Story tree panel

On the canvas, the Story Tree panel stays beside the Agent chat, with the
**Screenplay** and **Story Tree** panes visible side by side. The Screenplay pane
owns chapter, episode, and scene organization. Import a screenplay as `.docx` or
`.txt`. When the project already has scenes, choose **Append new episodes** to
add separate episode files, or **Update full screenplay** to compare a complete
replacement against the existing tree. Appending preserves existing scenes,
edits, canvas associations, and routes; an empty manually added episode with
the same number receives the imported scenes. If that episode already contains
scenes, append stops with a conflict instead of overwriting them. A proposed
connection between the old and new episodes is marked for review. The combined
source text remains available in the full screenplay editor. Appending extends
the end of the screenplay; to insert an episode earlier, edit or update the
full screenplay.
Chinese and Arabic chapter numbers are equivalent. Appending a lower episode
number is refused instead of putting it after a later episode. When a new
episode begins with several choices, each eligible entry is proposed; changing
dialogue in the full editor does not approve those connections.
When an author asks the Agent to write screenplay scenes, ordinary discussion
stays in chat while the Agent saves the completed screenplay to this pane.
New complete episodes are appended, and existing empty scenes can be filled.
An existing screenplay conflict stops the save instead of replacing content.
The Agent reports a failure if the
screenplay cannot be saved, and the author can review the saved scenes here.
The editor groups recognizable chapter, episode, and numbered
scene headings, labels dialogue, operations, choices, and state changes, and
proposes links from screenplay evidence. A unique match between a choice or
outcome and a branch scene is confirmed automatically; a clear, non-branching
continuation may also be confirmed. Ambiguous destinations, missing outcomes,
and routes inferred only from numbering or adjacency stay marked **Suggested**
for review. Scene headings and screenplay lines are retained as source text;
the importer may add structure and labels but does not rewrite or reorder the
screenplay. Repeated scene names within an episode receive numeric suffixes
such as `Cabin_1` and `Cabin_2`; numbering restarts in the next episode. The
suffix changes only the scene label, not the screenplay source text, and helps
video matching distinguish repeated scenes. AI analysis adds scene metadata
and route suggestions without replacing the original story beats.

Screenplay editing, continuation, and analysis buttons stay below the analysis.
The Screenplay pane's **Analyze screenplay with AI** groups the extracted
world, characters, conflicts, plot, and clues. Its source section groups
model-supplied claims by theme, identifies model-labeled inferences, and shows
the episode, scene, and excerpt.
The editor checks whether each excerpt occurs literally in that scene; it marks
missing or unmatched excerpts for review. A matching excerpt alone does not
prove that the claim follows from it, so authors must check the interpretation.
Older analysis results without evidence remain readable and are marked for
manual review. Analysis processes scene excerpts individually and saves a
revision-checked draft after each completed excerpt, for screenplays of up to
1,000 excerpts. If a model runs out of output space, the editor requests the
plot and evidence separately from the characters, locations and props, using
the full original excerpt for both. It saves the excerpt only after both
responses have been validated. If a request fails, retrying with the same model
and unchanged screenplay resumes from the saved excerpts. Editing the screenplay or choosing
another model starts a new analysis. Only a complete analysis replaces the
published overview; the screenplay itself is not rewritten. For larger
screenplays, intermediate excerpts remain in memory until the analysis finishes.

The **Story Tree** pane is a read-only view of the story flow: chapter, episode,
and scene order, scene metadata, and branch destinations. Pending-generation
badges appear here, not beside scene names in the Screenplay pane. It does not repeat
the content and structure editors from the Screenplay pane. Choose **Analyze
with AI** to analyze scenes whose screenplay inputs changed; inspect the
preview and apply it to update only changed scene metadata and routes. The
analysis keeps screenplay text, chapter, episode, and scene order, and leaves
unchanged sections and manually confirmed routes intact. Importing a revised
screenplay compares it with the saved tree: changed source is shown for review when that section
was edited by hand, and removed sections are marked rather than deleted
automatically. Fixed-plot lines are grouped in the outline and can be expanded
for the full source detail; AI analysis never rewrites or condenses the source
beats. The search box in the Story Tree footer finds chapter and episode
names, scene titles, route labels and destinations, and scene details without
filtering the tree. Use the previous/next controls or Enter and Shift+Enter to
cycle through matches; collapsed episodes, branches, and plot groups open when
a match is located.

Re-import matches unique source content before scene numbers, so inserting or
renumbering a scene keeps identifiable existing scenes attached to their canvas
nodes. Unchanged source retains manual edits and beat identities. Unrelated or
ambiguous replacements do not inherit another scene's canvas edits: unmatched
old scenes stay marked for removal review. Source-derived routes follow the
new order; manually edited routes remain available for review.

In the full screenplay editor, **Use translation as draft** preserves the
existing scenes, canvas associations and routes when you preview and apply it.
Keep chapter, episode and scene order, the numbered scene headings (including
branch suffixes), and the lines for interactive beats. A one-scene translation
may use a single unnumbered English film heading. If the structure cannot be
matched safely, correct the draft before saving; the project is not changed.
When importing into a tree with no active scenes, the new screenplay is imported
directly. Scenes already removed from the tree remain recorded for detaching
their existing canvas nodes, without being reused by the new screenplay.

Screenplay choices such as `选项一：A，前往10-A（选项一）。` can name an exact
scene destination. Complete, unambiguous named destinations take precedence over
positional route suggestions. An unresolved or ambiguous named destination is
left for review instead of being connected to the next scene. Manually edited
routes are preserved. Parenthesized text in scene names, including
`10-A（选项一）`, is retained as part of the name.

Choose **Generate nodes** to add every missing Scene without a setup preview or
replacing existing canvas Scenes. Generated nodes contain the Scene title and
interactive controls, not screenplay prose; screenplay text remains in the Screenplay pane
and the Story Tree. The editor automatically recommends Blank, Choice, or Ending
from the Scene's story-tree content. Node generation does not scan or assign
Library media. When generating story nodes, if no Main menu
preset is present, the editor adds it before the first story Scene, makes it the
project entry, and connects its `start` Exit to that first Scene. An existing
Main menu is reused; the menu stays outside the Story Tree and is not counted
as a generated story Scene. Manually adding a Scene still follows the existing
entry behavior described below. After every active Scene has a canvas node and
all story routes are confirmed and complete, choose **Match videos**. The
editor scans Library videos and matches by chapter, episode, and scene names.
It applies a unique reliable match automatically, never replaces an existing
background, and asks the author to choose among ambiguous candidates. Files
with the same name and identical contents count as one candidate; different
cuts with the same name still require a choice. Running the match again reports
scenes already using the selected video separately from newly added videos.
Opening a Scene also restores a missing background declaration when its single
background still names a project asset of the same type. Other assets remain scoped to their Scenes.
Remembered media folders sync per browser: refreshing one browser cannot remove
another browser's files from the shared Library. Scenes
without a match remain unchanged. After matching, the author can open each
Scene in the Workbench to refine its content. The canvas shows a circular
progress indicator during generation, updates, and video matching. Confirmed
and provisional routes are added as Exits on their source Scenes, including
newly generated ones. If an existing button already
emits the matching Signal, that button is reused; otherwise a button preset is
added to the source Scene, with multiple new buttons spaced along the lower
part of the screen. The target Scene only receives the graph connection; no
extra entrance button is added there. During **Update nodes**, only changed
tree-managed titles, story beats, operation buttons, and routes are updated.
Unchanged Scene source, unrelated manual markup, assets, custom Exits, and
canvas positions are preserved. Replacing a tree-managed beat or operation
button that was manually edited requires confirmation. A generated operation
button maps recognized long-press, directional swipe, repeated-click,
double-click, quick-click, and timed-QTE instructions to the corresponding
existing button behavior. Variable/state beats remain story text. Operations
that do not map to a supported behavior are flagged as ordinary-click
placeholders and still require configuration in the Scene editor; they are not
reported as fully implemented gestures. The editor reports when the
tree is still loading, contains no Scenes, or has no missing nodes. Deleting a
linked canvas Scene makes it eligible for generation again; the editor flushes
pending canvas changes before syncing and refreshes the canvas when syncing
succeeds. After
generation, the canvas fits all Scenes into view without moving or rearranging
them. Selecting a linked Scene in the tree switches to
the canvas, selects that Scene, and centers and zooms in on it without opening
its Workbench. Ending sections automatically use the Ending preset, explicit
choice beats use Choice, and other sections use Blank. The last active Scene
across the whole story is treated as an ending for route checks and video
matching; it does not need an outgoing route. When that final Scene has no
outgoing route or authored interactions, new-node generation defaults it to
the Ending preset. Choice, operation, and affection content keeps its
interaction behavior, explicit preset selections take precedence, and existing
canvas Scenes are not replaced. **Update
nodes** uses the same recommendations when it creates newly added Scenes, then
synchronizes changed titles and tree-managed connections. Changes to linked
Scenes are previewed and require confirmation before they are applied. Neither
operation replaces existing Scene source files or assets, and existing canvas
positions are preserved. Selecting a linked Scene on the canvas also selects
and scrolls to its story-tree entry, expanding collapsed chapters, episodes,
and branch groups as needed.
Removing a linked Scene or chapter from the tree detaches its canvas Node: the
Node stays at its existing position as an ordinary Scene and remains outlined
in red. Both confirmed and suggested tree routes are connected. Suggested routes
remain provisional: their canvas lines are amber and labeled as awaiting
confirmation. Explicit action/destination text matches take priority; unmatched
actions bind to the remaining candidates in tree order. Non-navigation
operations before a Scene's choices (when followed by further scene content), as
well as mid-scene operations followed by dialogue/state and a later action or an
unrouted ending Scene's narrative-followed operation, stay in the current scene
unless an explicit route binds them. The canvas labels them **In-scene** with no
connection handle, and authors can also mark or clear **Stays in scene** on
unconnected Scene button Exits or when adding a button in the Workbench.
Completing an in-scene control reveals the next operation or choices; it does not
restart the video or navigate. Real choices without a destination and ambiguous
post-choice operations still require review or an authored exit before release
export, including choices at the end of an excerpt.
Other routed actions get their own button and Exit, including choices beyond the starter
preset's two buttons. A Scene with multiple destinations also gets one button
per branch when a route uses a generic label such as "Next episode"; that
button uses the destination Scene's title. A single generic continuation
remains automatic. When a scene has multiple operation buttons and one
non-branching continuation, each button connects to that same destination
instead of creating a separate continuation Exit. Distinct branches retain
their own destinations; inferred missing branch routes remain Suggested.
Updating existing nodes previews the replacement of any previously generated
continuation Exit and reuses their existing buttons. Newly generated Choice scenes use a blank stage with the
existing editor button presets, positioned below the story-text panel; the
standalone Choice demo and previously edited scenes are not rearranged.
Hold, swipe, multi-click, double-click, quick-click, and
timed-click operations use the existing button motion presets. An action without
a valid candidate still gets its button and Exit, with a missing-target warning;
no unrelated Scene is invented as its destination. A missing target does not
block the other exits.

### Writing and exporting a screenplay

In **Screenplay**, select a scene to open its screenplay editor. Enter a writing
instruction and choose **Draft this scene**, **Continue this scene**, or
**Revise as requested**. The built-in screenplay writer receives the selected
scene, its chapter and episode names, nearby scene context, and its current
routes. It returns only a body for that scene; chapter, episode, and numbered
scene headings remain owned by the editor. Continue appends a passage, while
draft and revise return a complete candidate body.

AI output stays in a separate preview. It does not change the screenplay or
canvas until the author chooses **Use draft**. After adoption, the text remains
editable in the screenplay field; saving the Story Tree persists it. **Update
nodes** then previews tree-managed canvas changes and asks before overwriting
edited nodes. Discarding a preview leaves the screenplay untouched. The writer
uses the existing import syntax, including bracketed `【...】` tags such as
`【操作：长按】` or `【互动节点 ...】` (while narrative tags like `【闪回】`
stay prose), explicit `按钮：` / `操作：` prefixes, and `选项一：` / `选项二：`
for choices; prose action verbs alone are not promoted to operations. Unsupported
operations still need review in the Scene editor.

**Export screenplay** creates a normalized screenplay document as UTF-8 TXT,
Word, or a print-ready PDF flow. It writes chapter, episode, and scene headings
from the Story Tree, keeps repeated scene suffixes such as `_1` and `_2`,
labels branch, merge, and ending scenes, and preserves each scene's screenplay
body. PDF uses the browser's print dialog; choose **Save as PDF** there. The
existing Story Tree outline export remains available separately.

### Creating a story from a brief

When the Story Tree is empty, describe the story you want in the existing
left-side Agent chat. AI first creates a structured source story with labeled
mainline prose and complete prose for each meaningful branch point; each point
has 2 to 4 options, and further branch points may appear inside an option when
the story needs them. Branches may converge back to their enclosing line, but
convergence is not required. The screenplay-generation stage preserves the
source story's branch-point, option, and convergence counts; it retries once on
a mismatch and stops instead of inventing branches later. The workflow then
creates the outline, characters, episodes, scenes, operations, choices, and
Story Tree. The original brief is also supplied during screenplay generation so
explicit episode, scene, format, and length requirements carry through. Invalid
structured scene analysis gets one automatic format retry. Long generated source
stories are summarized in chronological chunks before screenplay generation;
completed chunk summaries are not checkpointed across process restarts, so a
failed retry repeats that model work while keeping the saved source story. The
generated source story limit is 1 MB.

The brief guide offers **Episodes 1–3**, **Episodes 1–6** and **Complete
screenplay**, as well as approximate length preferences. Specify the total
when requesting a complete screenplay. Explicit episode ranges are checked
against the actual numbered scenes. Choosing a linear story disables the
branch requirement. Otherwise each branch should repeat the corresponding
choice wording in its heading. Numbered targets and exact, one-to-one title
matches help detect swapped choices. Ambiguous matches remain suggestions;
conflicting conditional routes are not silently reassigned.

AI-written, continued and adapted screenplay branches must each provide at
least **30 seconds of estimated story**. Count from the selected route's
first scene up to (but not including) a shared scene or return to the
decision, or through its own ending. Link additional scenes with explicit
references such as `后续接1-5`. Each nested option has the same minimum.
The estimate uses 4 Chinese characters or 2.5 English words per second of
action and dialogue, excluding speaker labels, repeated lines, choices and
player operations. It does not measure or change video length. Adaptation
gets one retry; a failed check does not replace the screenplay. Import and
manual edits remain available for shorter material.

**Continue screenplay** asks about the next batch before writing. Its private
context includes recent scene excerpts, alternative routes and, when current,
the saved analysis. Review information available on each path separately.
New episodes must follow the last written episode without gaps. Newly repeated
choices or operations in one scene block a save; older repetitions are not
deleted. Filling empty scenes also updates the full screenplay. Successful
creation or continuation opens the screenplay for review. The **Analysis** tab
lists interaction types by episode from the screenplay itself, even offline.

Creation stops on the Story Tree for review. It does not generate canvas nodes
or alter the canvas. Review or edit the result, then start node generation as a
separate action when ready.

Suggested routes show their candidate destination and can be confirmed inline.
Generation and update also check for structural route gaps before creating
canvas connections. Missing choice destinations are matched against the next
branch group, including across episode boundaries and inconsistent branch scene
numbers. Ordinary scenes can continue to the next scene; sibling alternatives
join the next non-branch scene instead of being chained together. Explicit
screenplay scene references take priority over adjacency. Added routes are
persisted as Suggested and remain individually marked for confirmation in the
Story Tree; they retain the normal confirmation flow when an existing canvas
node needs updating.
Authored destinations, deliberately removed managed exits, removed scenes, and
explicit endings/replay outcomes are not overridden. Ambiguous or missing
referenced destinations remain unresolved rather than pointing at an unrelated
scene.
Save after confirmation; changing only confirmation status does not recreate
buttons or move nodes. Use **Update nodes** to repair existing incomplete
generations or apply changed destinations, with the usual confirmation before
overwriting. Existing button geometry, assets, and unrelated edits are retained.
A first Scene does not need an incoming route, and an ending does not need an
outgoing route. New tree Scenes are arranged from left to right by tree links on
a stable horizontal main axis.
Branches occupy local rows below that axis; a merge follows the longest incoming
branch and returns to its enclosing axis (the branch axis for a nested merge).
Later branch groups reuse available rows instead of progressively drifting
downward. Disconnected groups continue to the right, and new Nodes avoid occupied
positions horizontally, retaining clear fixed gaps. Existing Nodes are not moved;
this layout applies to newly generated Nodes, not automatic rearrangement of
previously edited canvas positions.
Nodes with no incoming or outgoing canvas connection receive a warning outline.

Background video candidates are ranked by scene, episode, and chapter names.
An explicit conflicting episode marker (including `EP02`, Arabic numerals, and
Chinese numerals) prevents automatic selection even when the scene name matches.
Only a unique best match is assigned automatically.

Canvas synchronization holds the story-tree revision until the canvas and tree
are saved. Concurrent saves using an older revision are rejected. If the final
tree save fails, the daemon restores this operation's graph, layout, and source
files so it can be retried without leaving partially generated nodes. This
rollback covers handled write errors, not a process crash or power loss.

## Creating a Scene

A new project opens with an empty Story canvas. Use the toolbar's **Add Scene**
control or describe the story in the chat; the first Scene added becomes the
Start.

1. The author chooses **Add Scene** on the canvas.
2. The **Add a Scene** window shows each Template (Blank, Main menu,
   Choice, QTE, Hotspot, Ending, Story map) as a
   picture with one line of summary, and they pick one. The right-click
   menu offers the same Templates as a list.
3. The Scene appears on the canvas with working starter content, and the
   Workbench opens.
4. The chat is focused with the new Scene as context, ready for "make this
   the Ash Club start screen, with a dark stone background and four entries".

A Template (Preset) is starter content plus instructions for the Agent. It is
not stored as a type, and a Scene created from "Main menu" can later become
anything.

## Scene Workbench

Opening a Scene shows its Workbench: a live preview that fills the page, with
a tool bar, short messages, and popovers floating over it. Every Scene gets
the same Workbench. There is no inspector: the Agent changes the Scene, the author
points at, edits, or draws on the preview to say what to change.

When you choose a local background video, the editor saves it in the Library
and uses the selected file to update the preview without downloading it back.
When opening a Scene or picking a saved Library video, the Workbench can
start standard H.264/AAC MP4 backgrounds from byte ranges and fetch more as
you watch or seek. The tools and background controls don't wait for the whole
file. Browsers or files that cannot use this path fall back to file playback.
Videos of 16 MiB or more upload in parts. The background control shows confirmed
progress; a transient failure retries the affected part while the page stays open.
After a page reload, choose the file again if its upload did not finish.

Opening the Workbench builds the selected Scene and its imports. Its preview
reuses the built-in button images already loaded by the editor. An unfinished
script in another Scene does not block that preview. Moving cards, panning, or
zooming the canvas saves the layout without rebuilding Scenes. The canvas still
checks the Story for errors after content changes, and Playtest and export
continue to build the whole Story.

```text
┌──────────────────────────────────────────────────────────────┐
│ Scenes / [Title]                      Replay · Play from here │
├──────────────────────────────────────────────────────────────┤
│                                                              │
│               ( Would open Club lobby  [Open] )              │
│                                                              │
│                        Live preview                          │
│                  (real Runtime, real assets)                 │
│                                                              │
│  ┌──────────────────────────────────────────┐ ┌──────────┐   │
│  │ ▶ Play  ⌖ Select  T Text  ✥ Move  ✎ Draw │ │ 2 issues │   │
│  └──────────────────────────────────────────┘ └──────────┘   │
└──────────────────────────────────────────────────────────────┘
```

The title is edited in place in the breadcrumb (Enter keeps it, Esc reverts).

### Live preview

The preview runs the Scene in the real Node Runtime. It is interactive:
clicking "进入俱乐部" in the preview takes the `enter-club` Exit. Instead of
leaving the Scene, a short message over the preview says where it would go,
such as "Would open Club lobby", with **Open** to go there; it fades after a
few seconds. Back, Replay, and Continue show the same way.

The header offers:

- **Replay** to play the Scene again from the start;
- **Phone playtest** to open Playtest at this Scene.

Both start from a new game, so every Scene must look right without earlier
progress. To see a Scene as it would be later in the game, play there in
Playtest or ask the Agent to show it.

### Preview tools

The tool bar at the bottom of the preview decides what the pointer does. Esc
always returns to **Play**.

- **Play** plays the Scene.
- **Select** picks an element for the chat; the picks show as chips in the
  composer. Shift-, ⌘- or Ctrl-click picks more, or removes one already
  picked. A picked image or video gets a small bar next to it to replace it
  from the Library, by uploading a file, or by asking the Agent to generate
  one; the asset is declared on the Scene and the Agent is asked to
  show it there.
- **Text** edits text in place. Enter keeps the change, Esc discards it.
  When the element was written in the Scene's HTML and holds only text, the
  change is written straight to that file, an Exit whose name was that text
  is renamed too, and a short message confirms it. Otherwise (text set by a
  script, or mixed content) the change is sent to the Agent, and the chat
  shows it working.
  Font selectors use fonts discovered in the system font folders. The
  **Game function settings** panel can scan system fonts, add a `.ttf`, `.otf`,
  or `.ttc` font folder, and set one global font. An explicit button font takes
  precedence over the global font. Reset it to use the global font again. Desktop folder paths are
  remembered locally; browsers that support persistent folder access remember
  the selected folder in the browser.
- **Move** drags an element to a new place; Esc during a drag puts it back.
  A press on inline text moves the box that holds it, and the Scene's root
  and background stay put. When the element was written in the Scene's HTML,
  the offset is written straight to its `style` as `translate` in cqw and
  cqh, so it holds at any screen size, and Undo takes it back. Otherwise (an
  element a script creates, or one whose own animation sets `translate`)
  the move is sent to the Agent.
- **Game settings** is one player-facing entry shared by every Scene. Choose
  its icon from **Media**, then drag it in the Scene preview to set its
  game-wide position. In **Select**, use the same proportional scale control
  as other selected buttons to resize it independently. Resizing preserves its
  position; moving or changing its icon does not restart the preview or its
  background video.
- **Return** is a player control shared by every Scene. It stays hidden on the
  Entry Scene while the game is at its home screen, then appears after the
  player enters another Scene. In the Workbench, switch to **Select** to edit
  it even on the Entry Scene: choose its icon and confirm the replacement in
  **Media**, use the same proportional scale control to resize it independently,
  or drag it to another position. Resizing preserves its position. Clicking it
  while playing opens the game menu; Esc opens the same menu.
  The default position is opposite the game settings control so both remain
  reachable. Its icon stays proportional inside the configured frame when
  replaced.
- **Game-wide button sound** in **Media** selects one audio Asset for all
  placed buttons and the player-owned Game settings and Return controls. It
  follows the game's UI sound toggle and volume. Choose another Asset to replace
  it, or remove it to silence button clicks. Audio uploads currently support
  MP3 and WAV.
- The scene inspector previews button labels, themes, feedback, artwork, motion
  settings and valid timing windows as you edit. Scrub the timeline to check
  when the selection appears. A newly chosen pressed image shows briefly.
  **Apply to current selection** saves the draft; changing the selection drops
  unapplied changes. Text styles still save immediately. When creating a button,
  the sample cannot trigger an exit or change game state. **Confirm add** creates
  the actual button and its configured exits.
- **Button settings** can replace a charge button's progress image without
  removing its timing or hold behavior. The image replaces the built-in rail,
  and its layer can be moved above or below the button label. Button presets
  keep normal and pressed images proportional within the current button frame
  when those images are replaced. The pressed image appears while the button is
  held by a pointer or activated with Enter or Space; hovering keeps the normal
  image. For a selected button, **Restore default** removes its normal and
  pressed image references while preserving its other settings and Library
  assets; the action can be undone.
- The Main menu uses the System artwork for New Game, Continue, and Story map
  by default. Older menu presets without a background also use these frames in
  canvas previews and playback, without rewriting saved scenes.
- **Apply appearance to matching buttons** treats New Game, Continue, and
  Story map as one menu group, separate from choices, ordinary clicks, and
  Back. Continue reads a save directly and does not need an Exit. Without a
  save, its text turns gray while its artwork stays at full opacity.
- **Button motion library** adds gentle floating, breathing glow, hover lift,
  success-check and error-shake click feedback, and a click-to-toggle selected
  highlight. Success-check and error-shake are explicit visual reactions on the
  configured button; the Runtime does not infer whether a story choice was
  correct or incorrect. Reduced-motion preferences suppress animated feedback.
- Built-in button presets are grouped by behavior. Rectangle and circle
  variants share one preset and use **Button shape**; click presets share one
  entry with selectable press, idle-hint, bounce, float, glow, hover-lift,
  result, or selected-state feedback. Swipe presets share one entry with
  separate background and success-disappearance options. A horizontal
  two-way swipe starts with its handle at the left; a one-way swipe starts at
  the end opposite its configured direction. In the swipe preset, set the normal
  and pressed button images separately from the rail and draggable handle images.
  Removing a rail or handle image and applying the change restores that layer’s
  built-in appearance. The horizontal Industrial preset scales its three images
  together. It starts with an empty groove. The red fill follows the handle in
  both directions. Releasing short of the opposite end resets the handle,
  clears the fill, and takes the incorrect exit. Releasing at the opposite end
  takes the correct exit. Legacy automatic scenes still take a connected
  incorrect swipe exit. Floating swipe buttons move
  the button itself and hide the rail and handle.
  Expanding hint and each navigation action remain distinct.
- **Button sound** is set per button. Choose **No sound** (the default) or
  preview a built-in Soft tap, Pop, Switch, Chime, or Confirm, then apply the
  selection. Each press plays once. No audio file is needed. The player uses
  the interface sound settings. Applying a button's appearance to other buttons
  leaves their sounds unchanged.
- **Apply appearance to same button type** copies the selected button’s current
  appearance across the project, including theme, images, font, text color, outline, glow, shadow,
  gradient and element scale. Disabled text effects are cleared on matching
  buttons. Position and rotation stay local. Options with a declared signal match other
  options; buttons without one match other such buttons. A swipe button’s rail
  and handle artwork are copied only to other matching swipe buttons. Labels,
  exits and timing stay local to each target. The current theme and images are
  included without a separate Apply step. The result appears below the button, and a successful bulk
  change can be undone in one step.
- **Back button** is an optional button preset for a branch result where the
  player should be able to choose again. It stays hidden while the Scene's
  background video plays and stays visible when the video ends, even if a
  previously configured time window has expired. Its normal image
  sets the button's aspect ratio; the pressed image and text use the same
  frame. For a video Scene with no outgoing connections, Back automatically
  remembers the choice that led there, even on a normal connection. It returns
  to that moment and holds the video and its options until another choice is
  made. Other Scenes still need **Allow Back** (`push`) on the incoming Exit.
- **Guides** adds persistent horizontal or vertical alignment lines over the
  preview. Drag a line to position it; drag it past the matching stage edge to
  remove it, or clear all guides. The lock toggle prevents guide movement.
  Guide positions and the lock state are saved per Scene in the editor layout
  and are not part of the exported game.
- **Position alignment** aligns selected buttons to a reference button by
  center or by left, right, top, or bottom edge.
- **Draw** draws freehand over the preview. The drawing is sent with the next
  chat message, on a screenshot of the preview.

There is no comment tool: saying what to change in the chat, with picks or a
drawing attached, does the same job.

### Background video timeline

When the Scene's background is a video, a timeline sits above the tool bar:
play and pause, the time, a track to scrub, and **Mark**. Mark pauses the
video and puts that moment in the chat as a chip, such as `0:04.2`, the way
**Select** puts an element there. The message carries the moment and a
screenshot of the preview at it, so the author can say "show the answers
here" and the Agent sees the frame they mean. Times count from the start of
the video file. A new Mark replaces the moment in the chat, and the track
shows where it is. Arrow keys on the focused track step a second, or a tenth
with Shift.

**Select** and **Move** reveal timed controls so they can be edited. Scrubbing
the timeline shows only the controls active at that frame, without closing
the selection panel. Click the scene to resume editing. During playback a
button and all its layers appear at the start time and hide at the end time.
Leave a choice's **Hide at** fields blank or set them to **0:00** to clear
its deadline. It remains clickable from its start time through the last frame
and after playback ends. Each choice has its own deadline. Interactive scenes
wait for input by default. Video-only scenes keep playing, and explicit
automatic playback in existing projects is preserved. Playback does not
pause on an open-ended choice while other controls in the same step still
have scheduled appearances or deadlines. Seeking across a deadline
does not count as a missed swipe. Re-entering its time window resets the swipe.

The timeline points at moments; it changes no files. Changing the video
itself, such as cutting it, is media work outside the Scene. It is editor
tooling run by the sandbox host, like picking, and the exported Player has
none of it.

### Issues

Nothing shows while the Scene is fine. When it has problems, an **N issues**
badge appears beside the tool bar; it opens a list of the Scene's issues,
errors from the preview, and Exits that go nowhere, each Exit with
**Connect…** and **Ask AI to create it**.

There are no type-specific forms. What used to be a Choice's options or a
Scene's duration now lives in the Scene's own content and is changed by
describing the change.

### Talking to the Agent about a Scene

When a Scene is open, the composer shows it as a chip, and the next message
carries it as context: its ID, source files, Signals and their targets, and
declared assets. Each element picked with **Select** adds a chip, a drawing
adds one more, and a moment marked on the
[background video timeline](#background-video-timeline) adds one too. The
message carries their descriptions and one screenshot of the preview, at the
marked moment, with the picks outlined and the drawing on it.
Removing a chip leaves it out of the message; the chips clear once sent. The
conversation shows only the chip labels; the Agent receives the full context.
The Agent edits the Scene's files. When its turn completes, the editor
reloads the project: the preview shows the change, new or removed Exits
appear on the canvas, and an Exit that goes nowhere shows up under the
issues badge.

Typical requests:

- "Make the right page an index of three cases; choosing one changes the left
  page."
- "Show the number of completed rounds on the left page."
- Picking "打开博弈笔记" and saying "this should lead to a new notes
  Scene".
- Picking a title and saying "use the pixel typeface from the main
  menu".

Small edits use the same loop, or the **Text** and **Move** tools
([Preview tools](#preview-tools)) for an element's words or place.

### Code, when it is really needed

The Workbench has no code. The Scene's files are in the **Code** tab, which
is always available. **Story** remains the initial view for new projects.

## Project Style

The Project Style is the project's shared visual language: the tokens in
`shared/style/theme.css`, the classes in `components.css`, and the behaviour
in `components.js`. It is stored as ordinary shared source files that every
Scene imports. The editor has no Style panel: a read-only view could not
change anything, so the style is changed in conversation, or in those files
from the Code view.

- The Agent reads and uses the Project Style whenever it builds a Scene.
- Authors can change the style through conversation ("make the whole game
  warmer, like lamp light on old paper").
- Changing the style updates every Scene that uses it.

The default Project Style shows background images and videos without a
decorative overlay. Previews, Playtest and exports also remove the original
vignette and film grain in older projects, preserving custom background effects.
The style displays dialogue as subtitles, answers as dark bars
across the screen, a ring for timed presses, and pulsing dots for hotspots.
Sizes follow the screen width (`cqw`), so a Scene looks the
same at any size. Until the author sets a background, each Template shows a
placeholder picture chosen by a class on its `.backdrop`. When a background
is assigned, the placeholder stays off during loading. On a scene change,
the player keeps the old scene until the new image or first video frame is
ready, the media fails, or three seconds elapse.

Project Style is how two different screens, such as the Ash Club menu and
archive, stay recognizably part of one game.

## UI on many Scenes

UI that appears on several Scenes, such as the Ash Club top bar or a **Home**
button, is a shared component (`shared/components/`). The author asks for it
in chat ("add a Home button to every chapter Scene"), and the Agent writes the
component once and imports it into each Scene that should show it.

Its buttons are that Scene's own Exits. They appear on the Scene's card and in
its Workbench, and are connected like any other Exit, so **Home** can lead to
the menu from one Scene and to the chapter list from another. A Scene that
does not import the component does not show it. There is no layer over every
Scene and nothing extra on the canvas; anything that must carry over between
Scenes, such as a score, is remembered by the game.

## Variables

A Variable is something the game remembers from Scene to Scene and keeps in
the save, such as a trust score or the items the player carries. Progress
inside one Scene, such as which hotspots were clicked, stays in that Scene;
content such as item definitions lives in shared code.

The author asks for them in chat ("a trust of three or more leads to the
good ending"), and the Agent adds each one with a starting value and a
one-line description. Open **Story variables** from the editor header to review
and manage them. You can add a variable and edit its purpose or starting value.
Existing names cannot be renamed or removed because Scene code and saved
progress may depend on them. A starting value is used for a new or reset game;
it does not overwrite a player's current saved progress. Internal
`affection_applied_*` markers are hidden from this editor and preserved by the
tool.

Variables using the `affection_` prefix are managed by story logic and are
read-only in **Story variables**. To adjust an affection character or its
starting value, use **Affection settings** in the Scene editor. If a variable is
named `affection_未指定角色`, check the related screenplay text because the
character was not identified.

Numbers, text, yes/no values, and structured JSON values are supported.
Structured values must remain valid JSON when edited.

A branch shows as Exits. A Scene that goes different ways declares one Exit
per outcome, and the Agent writes when each is taken. The canvas shows it on
the Exit row:

```text
Final talk
  ├─ Trusted ending    if trust is 3 or more   → Good ending
  └─ Not enough trust  if trust is below 3     → Bad ending
```

The condition is a description (Signal `when`), not a rule the editor runs:
the Scene decides which Exit to take, and the Agent updates the words when it
changes the logic. There are no Condition or Update State Scenes. Playtest
shows what the game remembers in its State panel, for when a branch goes
the wrong way.

## Playtest

Choose **Phone playtest** in the canvas header to start the real Runtime at
the Start Scene, with the saved game available through Continue. Choose the
same button in a Scene's Workbench to start there without changing the save.
The browser opens a window while the editor saves. Allow pop-ups for the
editor site if the browser blocks it.

Playtest reads media as each Scene opens, so an unavailable file on a different
branch does not prevent startup. Supported Library MP4 backgrounds play in
segments. If a Scene's media is missing, replace it in the editor and update
the preview.

The Playtest window places an interactive phone preview beside the project's
conversation. The current Scene is included as removable context when sending
a message, and the same conversation and available model choices are used as in
the editor. Rotate the phone to inspect a different orientation; the game keeps
its own aspect ratio. After an Agent changes files, choose **Update preview** to
load the new version. Updating restarts the current Playtest while retaining the
saved game; an update that cannot load leaves the existing preview in place.
The editor's
Playtest arrow menu holds **Replay Playtest**, which restarts the Playtest window
from the session's starting Scene with a new game. For a regular Playtest from
the project's Start Scene, this clears the saved game. A chosen start made with
**Play from here** leaves the saved game untouched. The same menu sits beside
**Play from here** in the Workbench and applies to the Playtest window with the
same save behavior. The Workbench's separate **Replay** button only restarts
that Scene's local preview. These controls stay outside the game; desktop
window controls and dragging use a native title bar outside the game surface.
When something breaks, a short note says so and offers **Ask AI to fix**, which
fills the adjacent chat with where the player was,
the Exits they took, and the errors, ready to send.

The [Story map](#story-map) shows which Scenes and Exits the author has
reached during the current Runtime session. It does not keep a separate
progress record or change the saved game.

The Agent reads the full record (current Scene, back stack, Exits taken,
State, errors, save) in serializable form, so it can verify a flow it just
built.

## Story map

Interactive films and visual novels often show players a map of the story:
the branches they have found, the ones still locked, and the endings
collected. The **Story map** Template is that screen. Generating a story tree
creates or reuses this hidden helper Scene and connects the Main menu's
**Story map** entry to it with a returnable navigation route. Its **Back**
button returns to the Scene that opened the map. The map stays off the story
tree and does not count as a story Scene.

If the Main menu's **Story map** Exit already points somewhere else, syncing
asks before redirecting it. A Story Map Scene already in the project is
reused instead of duplicated.

The map is drawn from the canvas's connections, not from where cards sit on
the canvas, so arranging the canvas never changes what players see. It
reads from the Start down: each Scene sits one row below the Scenes that
lead to it, and branches spread side by side. What it leaves out:

- Exits with **Allow Back** lead to side screens, such as an archive, and
  Navigation Exits lead around the game, so neither is a step in the story;
- connections back up the story, such as retrying after a failed QTE;
- Scenes marked off the map. Main menu and Story map Scenes start off it.
  The Scenes before and after one are joined, so a menu between two Scenes
  links them directly.

Players see the Scenes they have reached during the current Runtime session,
by name, and the Scenes one step past them as locked **???**, with a line for
each way they went and a count of Scenes and endings found. This progress is
not saved across Runtime sessions.

The author decides only what the map cannot guess, from a Scene's context
menu: **On Story map**, and **Ending**. A Scene with no Exits other than
Navigation ones is guessed to be an ending. The Agent can set both, and the
name players see when it should differ from the Scene's title. Asking the
Agent changes how the map looks, since it is the Scene's own code.

The Workbench previews a Story map Scene with everything seen, so the author
sees the whole map while editing; Playtest shows progress from its current
Runtime session.

## Relationship with Asset Canvas

Asset Canvas and Playable Nodes stay separate workspaces:

- Asset Canvas connections mean **data dependency** (this image is a
  reference for that video). Playable Nodes edges mean **player movement**.
  One canvas with two meanings for a line was a major source of complexity in
  the old editor.
- Generating media is exploratory iteration; arranging a playable project is
  structural work. They are different working modes.
- With Agent-first authoring, the Agent can find or generate the media a
  Scene needs, so the author does not need both on one canvas.

Separation must not make the authoring loop longer. Three bridges keep it
short:

1. **One Asset Library with stable project Asset IDs.** Asset Canvas results
   enter the Library. A project Asset ID such as `club-background` points at
   one Library asset, and Scenes use only the project Asset ID. **Replace**
   re-points that ID at a better Library asset, which updates every Scene that
   uses it without changing code.
2. **Media from the Workbench.** The preview toolbar's **Media** menu first
   asks where an image or a video goes, then opens the Library, with
   **Upload** for a new file. **As background** declares it on the Scene and
   shows it as the Scene's background at once, with Undo in the toast.
   **Add to chat** declares it and adds it to the chat as an attachment,
   next to any picked elements; the author says where it goes and sends.
   As background is unavailable when the Scene has no single background
   element, for example after the Agent removed it.
3. **Where used.** Asset Canvas can show which Scenes use an asset. This can
   come after v1.

If real use shows authors constantly switching between the two workspaces,
an asset side panel on the Flow canvas can be reconsidered then.

## Design decisions

### Templates

The editor ships eight Templates (Presets). Each contains starter source that
already uses the Project Style, its expected Signals, a one-line summary
for the author, and a brief that tells the Agent what the author usually
wants next. The brief is not shown to the author. Each Template's picture in
**Add a Scene** is a capture of the Scene it creates: the starter source
with the default Project Style and no background. The Story map's shows a
sample story partly played, since a new one has nothing seen to show.

| Template  | Starter content                                        | Starter Signals        |
| --------- | ------------------------------------------------------ | ---------------------- |
| Blank     | The background; a click or the video's end continues   | `next`                 |
| Main menu | Title, tagline, a list of entries, over the background | `start`, `story-map`   |
| Choice    | A subtitle line and answer bars that can read State    | `option-a`, `option-b` |
| QTE       | A key to press before a ring runs out                  | `success`, `fail`      |
| Hotspot   | A picture with pulsing spots, one Signal per spot      | `door`, `window`       |
| Ending    | Stamped ending title, closing lines, and Play again    | none                   |
| Story map | The branches seen so far, locked ones, endings found   | none (Back)            |
| Affection | Relationship meters and threshold-based choices        | `closer`, `distant`, `reassure`, `guarded` |

Template buttons default to System artwork. The value `script` on
`data-putenggame-button-preset` means the scene script owns interaction;
the player renders the button without binding a second click handler.
This preserves choice shortcuts, QTE timing, hotspot placement, restart,
map navigation and affection thresholds. Blank has no button.

Starter Signals are ordinary declared Signals; the author or Agent renames
and adds them freely. The set follows the old editor's story nodes: Open UI
became Main menu, Scene and the Continue interaction folded into Blank, and Start,
Condition, and Update State are not Templates because the Start badge, Scene
code, and Exit conditions cover them. Other screens, such as an archive or a
small game, start from Blank plus a description.

Templates live in puteng game, not in projects. Creating a Scene copies the
Template's source into `nodes/<id>/`; later Template changes do not affect
existing Scenes.

### Scene thumbnails

Thumbnails are screenshots of the real Scene, never a separate rendering.
Automatic Scene capture is not available in the browser-only build, so new or
stale thumbnails use the declared image asset or a neutral card until a
thumbnail is provided.
- Thumbnails are editor cache stored under `.ohmygame/thumbnails/` in the
  workspace. They are not part of `graph.json`, `editor/layout.json`, or the
  exported project.
- A thumbnail records the hash of the Scene's compiled output. When the source
  changes, the card keeps the old image with a _stale_ marker until the next
  capture replaces it.
- A Scene that has no thumbnail yet, or whose run fails, shows its first
  declared image asset, or a neutral card with its title.
- A Scene that fails to build shows its last good thumbnail dimmed with an
  error marker; opening it shows the error in the Workbench.

The same capture is attached to Agent requests about that Scene.

### Element picking, text editing, and moving

Picking (**Select**), in-place editing (**Text**), and moving (**Move**) are editor tooling
implemented by the sandbox host, not by node code, and they are disabled in
the exported Player.

1. **Select**, **Text**, or **Move** puts the preview into pick mode. The sandbox host
   draws a hover outline inside the node's surface and blocks node input.
2. With **Select**, clicking returns a **picked element** description: node
   ID, source location when known, CSS path within the node root, tag,
   visible text excerpt, bounding box, and the Exit (`data-signal`) it
   belongs to. Shift-, ⌘- or Ctrl-click adds it to the picks.
3. Preview builds add an inert `data-ohmygame-source="index.html:12:5"`
   attribute to every element written in the node's HTML. Elements created by
   JavaScript have no such attribute; the description then gives the source
   location of the nearest element around it that was written in the HTML,
   and the Agent finds the element from there. An element with none, such as
   one a script adds straight to the node's root, cannot be picked with
   **Select** or edited with **Text**: **Select** shows no hover outline for
   it and a click does nothing.
4. With **Text**, clicking makes the element editable. On Enter the host
   reports the text before and after, and whether the element holds only text
   and came from the node's HTML. The editor then replaces that element's
   text in the source file, only if the file still reads the old text;
   anything else goes to the Agent.
5. With **Move**, dragging moves the element with an inline `translate`
   added to the one it had. On release the host reports the element and its
   new offset in cqw and cqh, and whether it came from the node's HTML with
   no animation of its own that overrides `translate`. The editor then sets
   `translate` in that element's `style` attribute, only if the source still
   has the same tag there; anything else goes to the Agent. The Project
   Style's `.rise` entrance adds to the element's `translate`
   (`animation-composition: add`), so a moved element rises into its new
   place.
6. Picks and a drawing appear as chips in the chat composer and are sent with
   the next message together with one screenshot of the preview. The chips
   clear once sent.

### Video and image Scenes

"Advance when the video ends" is normally Scene content. The Project Style
includes a small `playScene()` component that shows the Scene's background
and emits a given Signal when a video ends. Clicking a video cannot skip it.
Images and empty backgrounds can be clicked to continue; clicks on controls do
not trigger the Scene-level action. Blank uses it.

Every Scene has one background: a `.backdrop` element
(`data-media="backdrop"`) whose `data-asset` and `data-type` say what it
shows. Blank is only the background; the other Templates put their content
over it. Setting the
background from the editor writes those two attributes in the Scene's HTML,
the same way text edits are written. `showBackdrop()` plays it the same way
everywhere: a video plays once with sound and stops on its last frame, an
image stays still. Exits decide when to move on.
The Scene settings file picker accepts PNG, JPEG, and WebP images as well as
MP4, MOV, and WebM video backgrounds.

For a Scene with one connected story Exit, **Automatically continue when the
video ends** is an optional Scene setting. When enabled with a background
video, player input cannot trigger the Exit; the Runtime takes that sole Exit
when the video ends. It is off by default and does not change other Scenes.
The setting is unavailable for navigation-only Exits or Scenes with multiple
connected Exits. Without this setting, existing button-driven navigation
remains unchanged.

### Multi-node Agent changes

The Agent may create several Scenes and Exits in one turn. The turn
review below is not built yet.

- Before each Agent turn, the editor records a checkpoint of `graph.json`,
  `editor/layout.json`, and the node and `shared/` source files.
- After the turn, the canvas highlights the change set: new Scenes and
  connections marked **New**, changed Scenes marked **Edited**, removed ones
  listed in a
  summary bar.
- The summary bar offers **Keep** and **Undo turn**. Undo restores the
  checkpoint. Continuing to edit implicitly keeps the change.
- New Scenes without a position in `editor/layout.json` are placed in the
  next free grid slot when the project is read. Slots fit the Scene card's
  screen shape and title, with a gap, and skip any position that would overlap
  an existing card, including cards moved off the grid. Saved positions stay
  where they are, and positions of removed Scenes are dropped. The Agent does
  not need to compute layout.

### Asset versions

The project has no separate version concept. A project Asset ID points at
exactly one Library asset. Choosing a better image means pointing that
project Asset ID at a different Library asset with **Replace**.

- Scenes that should change together share one project Asset ID.
- A Scene that must keep an image while others change uses a different
  project Asset ID, for example `club-background-night`.

This gives both "update everywhere" and "keep this one" without a pinning
system.


In the scene editor, use **Select** to pick a title, paragraph, subtitle text
element, or button. **Font**, **Font size**, **Text color**, and **Outline**
change just that element and save immediately. Choose **Default font**,
**Default size**, clear the color, or choose **No outline** to restore the
element's original styling. Outline follows the glyph contour. Its width is measured
outside the letter, so increasing it keeps the original fill visible, including
gradient text. **Source Han Sans**, **Source Han Serif**, and **LXGW WenKai** are
embedded in the app under SIL OFL 1.1, so exported scenes do not depend on the
viewer's system fonts. Only an explicit **Apply button appearance** copies
these settings to matching buttons. Explicit button fonts override theme and project defaults.
Other text elements still follow the project-wide font when set. Text embedded in video or image pixels is not a selectable
scene element.

Button text accepts explicit line breaks. Centered labels on rectangular
image presets wrap at the available width after scaling, without changing
the artwork's dimensions or the saved font size. On the built-in Industrial option image,
labels start just after the double chevrons and stay vertically centered,
including while pressed. The Industrial click prompt uses separate circular
idle and pressed images. Only the corner frame pulses, even when a Scene
waits for input. Activating the button removes the frame, not its label.
When a scene waits for input, the built-in
button entrance finishes so its controls are visible while playback is paused.
Drag the side handles to resize an element horizontally or vertically;
corner handles resize both axes.
The overall scale control retains the element's proportions. Use Ctrl+Z (or
Command+Z on macOS) to undo Scene edits, and Ctrl+Y or Ctrl+Shift+Z (or
Command+Shift+Z) to redo them. Text fields retain their normal typing undo.

On a public installation configured for OSS, large video uploads can send the
parts directly from the browser to private storage. Existing local assets
keep their URLs. The editor registers a video only after the server verifies
all parts and the file header; authorized reads redirect to a short-lived URL.
An export that needs a disk file fetches it on demand.

A video definition may specify an optional `browserPreviewAssetId` for a
compatible Library rendition (for example H.264 for an HEVC source). The
editor cover, workbench, browser playtest and Web playtest ZIP use that copy;
the underlying source and other exports retain the original media.

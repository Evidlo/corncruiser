# Construction kit rebuild: Beckman diagnosis, new kit and prompt trials

Exported Claude Code session `89a33287`, 2026-12-12 07:01 to end UTC. Tool output and thinking omitted; tool calls summarised. Host names, tokens and personal details redacted.

## User · 2026-12-12 07:01

pause the agent and have a look at its Beckman output.  its really messed up.  bad prompting or bad construction kit?

## Claude

- *Bash*: Pause the design run and pull up the Beckman design
- *Read*: /srv/www/buildings/b153.jpg
- *Bash*: Read the design prompt and construction kit
- *Bash*: Photograph Beckman from all sides and read the feature code
- *Read*: /tmp/claude_sim_around.png

That's the generic building. I stopped the run before it published that last group, so the Beckman design never reached the game. I'll preview it separately without putting it live:

- *Bash*: Preview the Beckman design from all sides
- *Read*: /tmp/claude_sim_around.png

Now it's clear. One more check, to see how common this is across the live designs:

- *Bash*: Count live designs whose features hang past their wall

**Mostly the construction kit. The model read the photo well.** It picked up the brick, the light bands, the teal glass bays, the pointed roof and the small corner tower. Three things then went wrong when the game built it:

1. **Flat-front assumption (the main bug).** The kit puts each piece at one depth, measured at the piece's centre. Beckman's front steps back by tens of metres, so anything wider than its section hangs in the air. That's what causes the floating pointed roof, the brick slab sticking out past the corner and the glass bay off the edge of a narrow wing.
2. **The model isn't told about the steps.** It only gets "the front is this wide" and places things by how far across the photo they appear. With sections at different distances, those positions land in the wrong spots. That's a prompting gap.
3. **Every side copies the photo's walls.** The photo shows the narrow end, where the interest is in the glass bays. Those only go on the front, so the long sides become blank brick with a few tiny windows.

The kit also has no curved top for the right-hand section or rounded glass bays, and its glass came out grey-blue instead of teal. And the judge only sees one view, from the photo's side, so it never saw the floating bits.

**How common it is:** 96 features on 80 of the 1,075 winning designs stick out past their wall. Some of those are entrance porches, which may be fine. From this run, it affects Beckman, Roger Adams Lab, the Law building and Trelease Hall.

**What I'd do before resuming:**
- **Kit:** fit each piece to the wall section it sits on, so nothing can float. This also fixes the existing designs without redoing them.
- **Prompt:** give the model the list of wall sections, with where each appears in the photo, its width and how far back it is. Also ask for separate window settings for the other sides.
- **Judge:** add a second view from an angle, and reject anything that looks broken.
- **New shapes:** a curved roof edge, rounded bays and tinted glass.

Then I'd redo this run's 22 finished buildings and carry on with the rest.

The run is paused at 22 of 124. Beckman's design only appears on the buildings page; the game still shows its plain version. Should I go ahead with all four?

## User · 2026-12-12 07:11

look at the last 10 outputs and try a few kits/prompts with qwen to see if you can improve them, then output your best to /www/buildings_kitchange.html

## Claude

I'll experiment in a sandbox, so neither the live game nor the design files change. First, the last 10 results:

- *Bash*: Collect the last ten results and the kit's shape helpers
- *Read*: /tmp/claude_sim_last10.png
- *Bash*: Build kit v2 in a sandbox copy

Now the matching section finder, the new prompt variants, and the test harness:

- *Bash*: Write the prompt and test lab; render numbered models and baselines
- *Read*: /tmp/claude_sim_mass.png
- *Bash*: Fix section finding and views, then run the sections-as-text variant
- *Bash*: Run the variant that also shows the numbered model
- *Bash*: Lay out old and new variants side by side
- *Read*: /tmp/claude_sim_k1.png
- *Read*: /tmp/claude_sim_k2.png
- *Bash*: Score the variants and let Qwen choose the photographed side
- *Bash*: Refine the prompt and wait for the side choices

Reasonable arguments, and it changed the side for 6 of the 10. I want to check that it's right rather than take its word for it:

- *Bash*: Compare photos with the four plain views
- *Read*: /tmp/claude_sim_sides.png
- *Bash*: Confirm changed sides with head-to-head votes
- *Bash*: Add selection and correction steps, apply the tie rule
- *Bash*: Run the full improved pipeline on the ten buildings

While that runs, I'll write the results page builder.

- *Bash*: Write the results page builder and wait for the pipeline
- *Bash*: Lay out the second round of variants
- *Read*: /tmp/claude_sim_k1.png
- *Read*: /tmp/claude_sim_k2.png
- *Bash*: Wait for selection and correction
- *Bash*: Keep waiting for selection and correction
- *Bash*: Lay out selected against corrected designs
- *Read*: /tmp/claude_sim_k1.png
- *Read*: /tmp/claude_sim_k2.png
- *Bash*: Render the final picks beside the originals and score them
- *Read*: /tmp/claude_sim_k1.png
- *Read*: /tmp/claude_sim_k2.png

That's a clear improvement on the five with complicated shapes, and about even on the simpler ones. Building the page with honest notes for each:

- *Bash*: Build the before-and-after page and check it
- *Read*: /tmp/claude_sim_page_desk.png

The Before/After labels are below the pictures, where they're easy to miss. Moving them to the top, and logging what I learned:

- *Bash*: Fix the labels, clean up, and log the findings
- *Read*: /tmp/claude_sim_page_phone.png

I rebuilt the kit and prompt in a sandbox and redid the last 10 buildings. By my eye, five are clearly better, one is mixed and four are about the same. The before/after page is here:

<host-url>

None of it is in the game yet.

**What changed**
- **Kit:** each piece is now fitted to the wall section it sits on, so nothing hangs in the air. Sides, back and individual sections can have their own walls. It can also make curved bays, curved roof edges and tinted glass.
- **Prompt:** Qwen is told where the front steps back and by how much, and places everything on a numbered section.
- **Which side:** my code sometimes guessed the wrong side of the building as the front. Qwen now compares the photo with plain views of all four sides.

**Results**
- **Clearly better:** Beckman, Saunders, Turner, Roger Adams and Blaisdell. These have more complicated shapes or differing sides. Beckman now has its curved teal bays, with nothing floating.
- **Mixed:** the Lincoln Building.
- **About the same:** Springer, Atkins, Henry and the American Football House. The house's roof runs the wrong way in the map data, which the kit can't fix.

**What didn't reliably help:** showing Qwen a numbered model of the building, or giving it a second round to correct itself. Each improved some buildings and worsened others.

**The main weakness is picking the winner.** I chose the versions on the page by eye, from up to five tries per building, so an automatic run would come out somewhat worse. Qwen's own vote preferred the new set 14 to 6, but it often changed its mind when I swapped the order.

**Next steps, if you agree:**
1. Put the new kit in the game. This also fixes the overhanging pieces on existing designs.
2. Redo the 22 finished buildings and continue with the other 102, making two or three tries each.
3. I pick the winners from contact sheets instead of relying on Qwen's vote.

The slower steps add up, so I'd expect the run to take several hours. The design run stays paused until you say so. Shall I go ahead with all three?

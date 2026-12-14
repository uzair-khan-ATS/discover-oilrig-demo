# ASCEND Discover: Gulf of Mexico demo prep

## The one sentence

ASCEND Discover reads an operational database nobody documented, works out how it connects, which processes its records describe and which rules the data follows, and turns that into context that an AI agent and applications can use, with every answer traced to its source.

The demo shows this on real, public W&T Offshore data. The findings are about W&T's real estate, but treat them as proof of capability, not as news to W&T: their own people can see this data. The pitch is what the same pipeline does on their private systems.

## Before the meeting

1. Run `Start Discover demo (Gulf of Mexico).cmd`. It starts the database container and the app at http://127.0.0.1:8720.
2. The status in the bottom left of the sidebar must say **Agent live**. If it says *Agent off*, the AWS session for Bedrock has expired: sign in to the `forge` profile again and restart.
3. Ask the agent one question, and press **Ask the agent to find another** on the Overview once. Each takes 1–2 minutes because the agent makes 5–15 tool calls. Doing both beforehand tells you Bedrock works and shows you roughly what it will say.
4. Open the Knowledge graph once, so its layout is warm.
5. Screen at 1500 px wide or more. The graph and process map need the space.

## The data sources

### 1. PostgreSQL database `gom_operations`

It holds real public records from BSEE, the US offshore safety regulator, for W&T Offshore in the Gulf of Mexico: 10 tables and 37,163 rows. **The database declares no foreign keys**, just like most real client systems.

| Group | Table | Rows | One row is |
|---|---|---|---|
| Assets | `platform_structure` | 291 | One structure, such as "EW 910 A". Structures at one site form a **complex**. Key: complex id + structure number |
| | `well_borehole` | 2,504 | One wellbore. Key: 12-digit API number. Status: PA (permanently abandoned), TA (temporarily abandoned), COM (completed) |
| | `pipeline_segment` | 520 | One pipeline segment, with its origin and destination, product, size and pressure rating |
| | `lease` | 272 | One federal lease (the right to produce from a block) |
| Compliance | `inspection` | 8,497 | One BSEE inspection visit. **Ends September 2024** |
| | `incident_of_noncompliance` | 6,794 | One INC, a violation notice: **W** warning, **C** component shut-in (equipment must stop), **S** facility shut-in (platform stops) |
| Lifecycle | `platform_application` | 60 | An application to install or modify a platform |
| | `structure_removal` | 208 | A decommissioning application: received, decided, removed, site cleared |
| | `plan_site` | 3,038 | A well site in an exploration or development plan: submitted, decided, cancelled |
| Output | `monthly_production` | 14,979 | One well's oil, gas and water for one month. **2024–25 only** |

### 2. Nine PDF incident investigation reports

These are BSEE investigations at W&T facilities, for example the **EW 910 A glycol regeneration skid fire** (9 February 2026, about $52k damage) and the EC 338 dry oil tank corrosion leak.

Each report is turned into structured data:
- facility and lease;
- the sequence of events;
- root and contributing causes, grouped into themes;
- equipment;
- corrective actions and INCs issued.

All nine are matched to their platform and lease in the database.

### 3. Ten Word documents

These are the OMB supporting statements behind BSEE's rules in 30 CFR 250, for example Subpart F (well workover), Subpart H (production safety systems) and Subpart Q (decommissioning).

Each one is turned into structured data:
- the operator's obligations, each with its CFR section;
- annual burden hours;
- the database tables it governs.

### How the tables connect

There are three identifiers:
- the **lease number**, which joins wells, platforms, plans, removals and production to leases;
- the **API well number**, which joins production to wells;
- the **complex id + structure number**, which joins INCs and removals to platforms.

**Discover found 9 of these links on its own**, each matching 99–100% of rows:
- the 7 lease and production links;
- two two-column links: INC → platform and removal → platform.

We added 6 weaker joins (74–89% of rows match), such as inspection → platform. They fall below Discover's 95% bar, and the diagram draws them dashed. Wells are placed at the nearest platform within 0.5 km. That is a position match, not a key.

## What Discover adds, and what is built on top

Know this split. It is the first thing a technical listener will probe.

| On screen | Produced by |
|---|---|
| Solid links on the ER diagram | **Discover**, from the data alone |
| The three processes and their maps | **Discover**, from the database's timestamps; no process model given |
| Rules, and the data-quality findings | **Discover** |
| Dashed joins | Us, measured on the data |
| The four alerts on the Overview | Queries we wrote on top of Discover's context |
| The extra alert from the agent's button | **The agent**, live, from the same context |
| Estate map, structured documents, vocabulary (ontology), knowledge graph | Built by us on Discover's links and Claude's document extraction |
| Ask Discover | Claude (on our AWS Bedrock), with read-only tools over all of it |

**How to say it:** "Discover does the understanding: links, processes, rules. Everything you see is built on that in days, and the agent can use it directly."

## The demo (about 12 minutes)

The sidebar tells the story in two groups:
- **Enterprise Context** is what Discover builds: Data sources, Knowledge graph, Rules, Vocabulary.
- **Applications** are what runs on that context: Overview, Estate map, Process & what-if, Ask Discover.

Walk it top to bottom. The app opens on the Overview, so click **Data sources** first.

### Part 1: the context Discover builds

#### 1. Data sources (2 min)

- "One live operational database, the regulator's view of W&T. It declares no keys: nobody told us how it connects."
- Point at the solid blue lines: "Discover found these from the data. That includes two-column keys, like an INC pointing to a structure through complex plus structure number."
- Open **Documents**, then the **EW 910 fire**: "An investigation report as structured data: causes, equipment, actions. It's matched to the platform in the database."

#### 2. Knowledge graph (1 min)

- Let it settle: "Every platform, well, lease and pipeline, joined to the investigations, equipment, causes, regulations and vocabulary. This is the context, and it's what an agent reads."
- Search **EW 910**, then click through to its equipment and the fire investigation.

#### 3. Rules (1 min; skip for a purely executive audience)

- "20 business rules, mined, none declared. And where the data breaks them: **41 pipelines** were recorded as started before they were approved, and **15** were abandoned before abandonment was approved. That's a data-quality or compliance list nobody asked for."
- **Vocabulary** (the page is titled Ontology): show it only if asked. A diagram at the top shows how the 16 concepts relate (26 relations; hover one to trace them, click to read its definition). Each concept is tied to its table and columns, with an ontology (OWL) download.

### Part 2: applications on that context

#### 4. Process & what-if (3 min)

- Maps open with every path shown. Scroll to zoom, drag to move, and press **Fit** to see the whole map. A crowded map, such as Plan review with 101 paths, opens zoomed in on the selected step. The **Paths shown** slider simplifies it to the most common paths.
- Open **Structure decommissioning**: "Nobody gave Discover this process. It rebuilt it from date columns: 185 decommissioning cases, median 15 months from application to removal."
- The highlighted step, from application decided to structure removed, holds the most waiting: 141 cases, median about 7 months.
- Move **Shorten this wait by** to 50%: the median cycle drops from about 15 to about 11 months. "A what-if on the real cases, not a model."
- Press **Play** to replay every case, then **Show affected assets on the map**.
- The other two processes: **Plan review**, with a median of 49 days from submission to decision; and **Well drilling**, with a median of 18 days from spud to total depth.

#### 5. Ask Discover (2–3 min)

- Ask the **Incident learning** question about the EW 910 fire. Narrate the steps as they appear: it queries the database, reads the report, walks the graph.
- Point at the answer's shape: a bold finding, evidence with sources, and one action.

#### 6. Overview and Estate map: close (2 min)

- "Because the context exists, portfolio questions take minutes."
  - **33 of 99** standing complexes produced nothing in 2024–25. They carry a decommissioning obligation.
  - Component shut-ins rose **+76%** (74 against 42).
  - **180 of 191** temporarily abandoned wells have held that status for over 5 years; the oldest since 1967.
- **Show on map** for the idle platforms. Press play for 1950–2026. On the map, scroll to zoom and drag to move. **Reset**, or a double-click, returns to the whole Gulf. **Clear** on the blue bar removes a highlight.
- Finish with **Ask the agent to find another**: "This one isn't written by us; the agent is finding it now." In testing it found six structures approved for removal that are still standing past their planned dates. Results differ from run to run.

## How it answers the use cases

| Use case | Where it shows |
|---|---|
| Decommissioning exposure | Idle-platform alert, the map, the decommissioning process and what-if, the agent's Subpart Q answer |
| Compliance trend | Shut-in chart and alert, per-platform INC history on the map |
| Incident learning | Structured investigations, the recurring cause theme, the agent checking the same equipment across the fleet |
| Regulatory exposure | Temporarily abandoned wells alert, linked to the Word regulations |
| Process improvement | Three mined processes, what-if, data-quality exceptions |
| Context for agents | The knowledge graph, the vocabulary and its ontology (OWL) download, the agent citing sources |

## Questions you'll get

| Question | Answer |
|---|---|
| Did Discover find all of those joins? | "Nine of them, including the two-column keys. The six dashed ones fall below its 95% bar; we added them and they're drawn differently." |
| Are the alerts automatic? | "Four are queries we wrote on Discover's context in minutes each. The button asks the agent to find one more itself." |
| This is public data, we know this. | "Deliberately: public data, done in days. On your maintenance, production and permit systems, the same pipeline finds what you don't know." |
| Is an "idle" platform really idle? | "No production from wells within 0.5 km in 2024–25. Some may be junction or compression platforms. It's a review list, not a verdict." |
| Is the what-if a simulation? | "No. It applies the change to every real case and recomputes. There's no resource or queue model." |
| Where does the AI run? | "Claude on Bedrock in our AWS account. Database access is read-only with an 8-second limit, and every answer cites its source." |
| How does it scale? | "This run took about 21 minutes for 37k rows, mostly rule and process mining. Discover uses database statistics and sampling on large tables, and model calls grow with the schema, not the rows." Don't claim more: it hasn't been shown at scale here. |

## Avoid

- **"Digital twin" and "simulation".** Say estate map and what-if.
- **Inspection-based claims after September 2024**, or production before 2024.
- **Promises about the agent's exact words.** Answers vary between runs.
- **Mining library names.** Say "Discover".

## Known limits

- **Composite keys:** Discover's two-column key discovery is new. It is on branch `feature/streamlit-semantics`, uncommitted, and was run here as Discover's link step on this database. A full pipeline re-run is still needed for its process mining to use those links.
- **Lifecycle processes hidden:** Discover also mines the lifecycles of platforms, pipelines and leases. The demo leaves them out because their long "waits" are an asset's working life, not a delay.
- **Junk object types:** Discover still creates them from ID prefixes in the INC and inspection tables. The demo hides them; this is open Discover work.

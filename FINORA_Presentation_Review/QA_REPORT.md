# QA Report — FINORA Tech Expo 2027 Deck

**Status: PASS** — all required structural, branding, content and layout checks completed successfully.

Built from the official `Tech_Expo_2027_TEMPLATE.pptx` (unmodified). The deck was populated programmatically, rendered with Microsoft PowerPoint 16.0, and audited against the template and the approved content.

---

## 1. Deliverables

| File | Description |
|---|---|
| `FINORA_Tech_Expo_2027.pptx` | Editable 7-slide deck with speaker notes embedded on every slide |
| `FINORA_Tech_Expo_2027.pdf` | 7-page visual reference exported from PowerPoint |
| `FINORA_Slide_Montage.png` | Contact sheet of all 7 slides (2786 × 1020) |
| `FINORA_Speaker_Notes.md` | Full speaking script, timing and Q&A guardrails |
| `QA_REPORT.md` | This report |

The output folder contains these five files only.

---

## 2. Template preservation

| Check | Result |
|---|---|
| Slide count and order | **7 slides**, unchanged order |
| Slide size | **20 × 11.25 in** (16:9 widescreen), unchanged |
| Theme, slide master, layouts | **24 of 25 parts XML-identical.** The 25th part (`slideMaster1.xml.rels`) differs only in element order; all 12 relationships, IDs and targets are identical, so it is semantically unchanged |
| Branding artwork | Decorative shapes, logos, red frame and footer band left untouched |
| Footer text | “Tech Expo 2027 \| January 28 & 29” present on all 7 slides |
| Slide numbers | 01–07 present on all 7 slides |
| Official headings | PROJECT TITLE; INTRODUCTION; PROBLEM STATEMENT / OBJECTIVES; PROPOSED SOLUTION (×2); PROTOTYPE / MODEL; CONCLUSION / REFERENCES — all retained |
| Template source file | Not modified or overwritten |

**Pixel proof of branding preservation:** each rendered slide was compared with the template render at 1920 × 1080 across eight fixed branding regions (top band, both corner logos, footer band, both bottom corners, left and right edges). Across all 7 slides, the **worst** region difference was `mean = 0.0000`, `0.000%` of pixels differing by more than 10 levels.

---

## 3. Slide-by-slide compliance

| # | Template heading | Content added | Requirement check |
|---|---|---|---|
| 1 | PROJECT TITLE | FINORA; “AI-Powered Fish Farm Early-Warning System”; approved tagline; team names and role; Parul University · Tech Expo 2027 · Green Tech & Sustainable Futures; three parameter chips | No placeholder text remains; template placeholder box removed |
| 2 | INTRODUCTION | Why pond water matters; DO / pH / temperature cards; move beyond readings to trends and possible future risks; readings → trends → possible risks strip | Matches approved introduction; no added statistics |
| 3 | PROBLEM STATEMENT / OBJECTIVES | Three problem points; “The gap” callout; five numbered objectives | All five approved objectives present; wording preserved |
| 4 | PROPOSED SOLUTION | “From Pond Data to Early Warnings”; five-step workflow; dashboard summary; approved closing line | Steps in approved order; dashboard content matches; closing quotation exact |
| 5 | PROPOSED SOLUTION | “More Than Monitoring — Understanding What Happens Next”; six equal-weight feature cards; “SIX FEATURES · EQUAL PRIORITY” label | Six features, equal visual priority, approved wording; insurance feature limited to chronological evidence organisation |
| 6 | PROTOTYPE / MODEL | Four editable concept mockups: Pond Dashboard, Forecast & Early Warnings, Interactive 3D Pond, Farm Records & Evidence; disclaimer “Concept visuals — proposed FINORA experience.” | Disclaimer present and prominent; no photo-real prototype claim; mockups built as native shapes |
| 7 | CONCLUSION / REFERENCES | “Helping Farmers Look Ahead”; five approved conclusion points; approved closing line; exactly three references | References 1–3 exactly as supplied, including URLs |

---

## 4. Claims and scope audit

| Rule | Result |
|---|---|
| No invented statistics or accuracy results | **Pass.** No percentages, accuracy figures or measured farm results appear. Values inside the Slide 6 mockups (e.g. 6.9 mg/L, 28.3 °C) are illustrative interface examples under the concept disclaimer — not presented as measurements |
| No completed-implementation claims | **Pass.** No “built”, “tested”, “validated” or “deployed” claims. Slide 6 is explicitly labelled as concept visuals |
| No development phases or future hardware/sensor plans | **Pass.** No phase language or hardware roadmap appears |
| Insurance scope | **Pass.** Records feature is framed as chronological evidence organisation that “may support insurance purposes”; no claim preparation, submission or insurer integration |
| Six features equal priority | **Pass.** Equal card sizes and styling, plus an explicit equal-priority label |
| Slide 6 disclaimer | **Pass.** Exact text: “Concept visuals — proposed FINORA experience.” |
| Slide 7 references | **Pass.** Exactly the three supplied sources, with working URLs |
| Template content meaning preserved | **Pass.** Official headings and footer unchanged; approved copy used verbatim where specified |

Automated scans for prohibited terms (`Phase`, `hardware`, `sensor`, `accuracy`, `claim`, `insurer`, `validated`, `tested`, `built`, `implemented`, percentages) returned **no offending visible text**.

---

## 5. Layout and rendering QA

| Check | Result |
|---|---|
| Text overflow | **0** text shapes exceed their box (PowerPoint measured bound height vs. shape height, 2 pt tolerance) |
| Content vs. branding collisions | **0** content shapes intersect the protected logo/footer regions |
| Placeholder remnants | **0** (`TEAM DETAILS`, `TEAM NAME`, `TRACK NAME`, `Add 3 to 4 pictures`, `Click to edit`, etc.) |
| Off-slide shapes | **0** |
| Unintended text collisions | **0.** The only bounding-box intersections are the template footer text and slide-number boxes (pre-existing design), and adjacent short labels inside the Slide 6 mockups where glyphs do not actually touch |
| Broken images | **0.** All media parts decode successfully |
| Content area | Kept inside the safe area (approx. x 0.85–19.15 in, y 2.0–8.5 in); headings sit below the official template headings |
| Readability | Primary slide copy 12–24 pt; references 10.5 pt. Text below 10 pt is limited to secondary parameter-chip captions (9.5 pt) and illustrative microcopy inside the Slide 6 concept-UI mockups |
| Editability | All layout, charts, icons and mockups are native PowerPoint shapes; only the two hero pond illustrations are raster images |

---

## 6. Fonts and rendering

- The template’s official families, **Montserrat** and **Open Sans**, were installed for the build so headings and body copy match the brand.
- The template’s `"Montserrat Bold"` font reference (a style name, not a family) was normalized to `Montserrat` + bold so it renders correctly.
- Visible copy uses only Montserrat and Open Sans.
- The PDF contains embedded subsets of Montserrat Regular/Bold/SemiBold and Open Sans Regular/Italic/SemiBold/Bold. A Times New Roman entry also appears because it is declared in the preserved theme as a complex-script fallback; no visible Latin text uses it.

**Known limitation:** this PowerPoint build does not expose font embedding through automation, so the `.pptx` references the fonts rather than embedding them. The PDF is the exact visual reference. For editing or presenting from another machine, install the free (OFL) Montserrat and Open Sans families, or present the PDF.

---

## 7. Verification method

1. Rendered the source template and the finished deck to PNG at 1920 × 1080 through PowerPoint COM.
2. Compared branding regions pixel-by-pixel with Pillow.
3. Compared theme/master/layout XML using canonical XML serialization.
4. Measured text-box overflow and content/brand intersections through the PowerPoint object model.
5. Scanned all slide text for required phrases, placeholders and prohibited claims.
6. Counted PDF page objects and inspected embedded font names.
7. Checked the final output folder contains exactly the five deliverables.

*Report generated for the FINORA Tech Expo 2027 submission package.*

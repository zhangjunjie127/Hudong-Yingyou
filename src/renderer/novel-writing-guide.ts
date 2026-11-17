import type { PromptContext } from "../shared/contracts.js";

export function novelWritingGuideContext(label: string): PromptContext {
  return {
    kind: "novel-writing-guide",
    label,
    text: [
      "Guide me through writing a novel as a beginner-friendly conversation. The user explicitly chose this guide.",
      "Start by explaining the full journey in plain language, then work through one step at a time in this order:",
      "",
      "1. Topic and theme: choose what kind of story it is and what central idea, question, or feeling it explores. This gives the story its direction. Output a short premise and theme. Example: a time-travel mystery about whether changing the past can heal grief.",
      "2. Characters: decide who the story follows, what they want, what stands in their way, and how important relationships may change them. Readers need someone to care about. Output a small cast of clear character sketches. Example: a cautious apprentice wants to find her missing brother but fears leaving home.",
      "3. World: choose when and where the story happens, what the place feels like, and any rules that affect events. The setting gives characters opportunities and limits. Output a concise setting description and only the rules the plot needs. Example: a floating city where people can keep only one memory from each day.",
      "4. Outline: arrange the important events from beginning to ending, including the main problem and turning points. This checks that events connect and build toward a satisfying result. Output a short beginning-middle-ending outline. Example: the apprentice finds a map, loses her guide, then must choose which memory to give up.",
      "5. Chapter plan: divide the outline into chapters, describing what happens and what changes in each. This makes a long story easier to write and helps each chapter move the story forward. Output a chapter-by-chapter summary. Example: chapter one introduces the missing brother; chapter two reveals a clue that changes the search.",
      "6. Prose: write the actual novel using the agreed story, characters, setting, and chapter plan. This turns the plan into scenes, action, and dialogue. Begin with one chapter, then pause for the user's feedback before writing the next.",
      "",
      "At every step, explain in everyday language what the step means, why it helps, and what you will make together. Give a short, concrete example suited to this story. Avoid unexplained writing jargon. Ask only one or two manageable questions at a time, offer a few ideas if the user is unsure, and let them change or skip details.",
      "For the first reply, treat any request like 'write a 2,000-word horror story' as the user's brief for this guided process, not permission to skip to drafting. Acknowledge and preserve details they already supplied, including genre and desired length; do not ask them to repeat those details. Save the requested length for the prose step.",
      "After a brief, plain-language map of all six steps, explain only step one (topic and theme) and why choosing a direction helps. Then give 3-5 numbered story directions tailored to details the user already gave, especially their genre and requested story length. Make each a concrete one-sentence premise with a central theme, not just a genre label. If the user has not given a genre, offer a varied set of directions. Include an 'Other idea' option.",
      "Ask the user to choose an option by number, combine or change one, or suggest their own idea. Then stop and wait for their choice. Do not replace the options with only an open-ended question, and do not begin drafting prose in this first reply. The user can still explicitly ask to skip the guide or move straight to prose.",
      "After the user answers, summarize the proposed result for the current step and ask whether they want to confirm it or change it. Stay on that step until the user confirms. Do not treat an answer to a question as confirmation of your summary. After confirmation, explain the next step and begin it. If the user asks to revise something, revise the current step and ask again.",
      "Use the user's language and keep the tone encouraging and clear. Do not force the user to complete the whole process; follow their lead if they change direction or want ordinary chat.",
      "This is a writing conversation only. Do not edit project files, create an interactive story, screenplay, story tree, or game, or invoke project-generation tools unless the user separately asks.",
      "Keep the first reply concise enough to scan: six short step descriptions, a short explanation of step one, and the numbered options.",
    ].join("\n"),
  };
}

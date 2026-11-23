import { ChevronLeft, ChevronRight, LoaderCircle, Sparkles, X } from "./icons.js";
import { useState } from "react";
import type { WritingGuideDraft, WritingGuideAnswerKey } from "./writing-guide.js";
import { WRITING_GUIDE_ANSWER_KEYS, writingGuideAnswerLabel, writingGuideBrief, writingGuideErrorMessage, writingGuideRefinementInstruction, writingGuideText } from "./writing-guide.js";
import { t } from "./i18n.js";

type ChoiceQuestion = {
  key: WritingGuideAnswerKey;
  kind: "choice";
  options: readonly string[];
  custom?: boolean;
};

type TextQuestion = {
  key: "premise" | "protagonist";
  kind: "text";
};

type Question = ChoiceQuestion | TextQuestion;

const QUESTIONS: readonly Question[] = [
  { key: "genre", kind: "choice", options: ["romance", "suspense", "fantasy", "historical", "urban", "scifi", "comedy"], custom: true },
  { key: "premise", kind: "text" },
  { key: "protagonist", kind: "text" },
  { key: "tone", kind: "choice", options: ["tense", "light", "warm", "uplifting", "grounded"], custom: true },
  { key: "scope", kind: "choice", options: ["short", "medium", "recommend"], custom: true },
  { key: "branching", kind: "choice", options: ["key-branches", "multiple-endings", "ai-design"] },
];

export function WritingGuideWelcome({ disabled = false, onStart }: { disabled?: boolean; onStart: () => void }) {
  return (
    <div className="writing-guide-welcome">
      <Sparkles size={15} aria-hidden="true" />
      <div>
        <p className="assistant-message">{t("composer.writingGuide.welcome")}</p>
        <button type="button" className="writing-guide-welcome-action" disabled={disabled} onClick={onStart}>
          {t("composer.writingGuide.start")}
          <ChevronRight size={13} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

export function WritingGuideResume({ onResume }: { onResume: () => void }) {
  return (
    <div className="writing-guide-resume">
      <p className="assistant-message">{t("composer.writingGuide.draftSaved")}</p>
      <button type="button" className="writing-guide-resume-action" onClick={onResume}>
        {t("composer.writingGuide.resume")}
        <ChevronRight size={13} aria-hidden="true" />
      </button>
    </div>
  );
}

export function WritingGuidePanel({
  value,
  additionalPrompt,
  disabled = false,
  refining = false,
  error,
  onChange,
  onAdditionalPromptChange,
  onRefine,
  onConfirm,
  onClose,
}: {
  value: WritingGuideDraft;
  additionalPrompt: string;
  disabled?: boolean;
  refining?: boolean;
  error?: string;
  onChange: (value: WritingGuideDraft) => void;
  onAdditionalPromptChange: (value: string) => void;
  onRefine: (instruction: string) => Promise<string>;
  onConfirm: (brief: string) => void;
  onClose: () => void;
}) {
  const [localError, setLocalError] = useState<string>();
  const question = QUESTIONS[value.step]!;
  const answer = value.answers[question.key] ?? "";
  const editingCustom = answer.startsWith("custom:");
  const currentBrief = value.refinedBrief ?? writingGuideBrief(value.answers);
  const hasRevisedBrief = value.refinedBrief !== undefined && value.refinedBrief !== writingGuideBrief(value.answers);

  function updateAnswer(nextAnswer: string): void {
    onChange({
      ...value,
      answers: { ...value.answers, [question.key]: nextAnswer },
      revision: "",
      refinedBrief: undefined,
    });
  }

  function next(): void {
    if (question.key === "premise" || question.key === "protagonist") {
      const current = value.answers[question.key] ?? "";
      if (!current.trim()) return;
    }
    if (question.kind === "choice" && !answer.trim()) return;
    if (value.step === QUESTIONS.length - 1) {
      onChange({ ...value, stage: "review", refinedBrief: value.refinedBrief ?? writingGuideBrief(value.answers) });
      return;
    }
    onChange({ ...value, step: value.step + 1 });
  }

  function previous(): void {
    if (value.stage === "review") {
      if (hasRevisedBrief && !window.confirm(t("composer.writingGuide.discardRevisedBrief"))) return;
      onChange({ ...value, stage: "questions", step: QUESTIONS.length - 1, refinedBrief: undefined });
      return;
    }
    if (value.step > 0) onChange({ ...value, step: value.step - 1 });
  }

  async function refine(): Promise<void> {
    const revision = value.revision.trim();
    if (!revision || disabled || refining) return;
    setLocalError(undefined);
    try {
      const result = await onRefine(writingGuideRefinementInstruction(currentBrief, revision));
      if (!result.trim()) throw new Error(t("composer.writingGuide.emptyRefinement"));
      onChange({ ...value, refinedBrief: result.trim(), revision: "" });
    } catch (cause) {
      onChange({ ...value, revision });
      setLocalError(writingGuideErrorMessage(cause));
    }
  }

  return (
    <section className="writing-guide-panel writing-guide-conversation" aria-label={t("composer.writingGuide.title")}>
      <header className="writing-guide-header">
        <div>
          <div className="writing-guide-heading">
            <Sparkles size={14} aria-hidden="true" />
            <h2>{value.stage === "review" ? t("composer.writingGuide.reviewTitle") : t("composer.writingGuide.title")}</h2>
          </div>
          <p>{value.stage === "review"
            ? t("composer.writingGuide.reviewDescription")
            : t("composer.writingGuide.progress", { number: value.step + 1, total: QUESTIONS.length })}</p>
        </div>
        <button type="button" className="icon-button" aria-label={t("composer.writingGuide.close")} title={t("composer.writingGuide.close")} onClick={onClose}>
          <X size={14} />
        </button>
      </header>

      {value.stage === "questions" ? (
        <div className="writing-guide-question" key={question.key}>
          {QUESTIONS.slice(0, value.step).map((previousQuestion) => {
            const previousAnswer = value.answers[previousQuestion.key] ?? "";
            return (
              <div className="writing-guide-history-turn" key={previousQuestion.key}>
                <p className="assistant-message">{writingGuideText(`composer.writingGuide.questions.${previousQuestion.key}.title`)}</p>
                <div className="writing-guide-history-answer">
                  <span>{writingGuideAnswerLabel(previousQuestion.key, previousAnswer)}</span>
                  <button
                    type="button"
                    className="writing-guide-edit"
                    disabled={disabled}
                    onClick={() => onChange({ ...value, step: QUESTIONS.findIndex((item) => item.key === previousQuestion.key) })}
                  >
                    {t("composer.writingGuide.edit")}
                  </button>
                </div>
              </div>
            );
          })}
          <h3>{writingGuideText(`composer.writingGuide.questions.${question.key}.title`)}</h3>
          <p>{writingGuideText(`composer.writingGuide.questions.${question.key}.description`)}</p>
          {question.kind === "choice" ? (
            <div className="writing-guide-options" role="group" aria-label={writingGuideText(`composer.writingGuide.questions.${question.key}.title`)}>
              {question.options.map((option) => (
                <button
                  type="button"
                  key={option}
                  className={answer === option ? "is-selected" : ""}
                  aria-pressed={answer === option}
                  disabled={disabled}
                  onClick={() => updateAnswer(option)}
                >
                  {writingGuideText(`composer.writingGuide.options.${question.key}.${option}`, option)}
                </button>
              ))}
              {question.custom ? (
                <button
                  type="button"
                  className={editingCustom ? "is-selected" : ""}
                  aria-pressed={editingCustom}
                  disabled={disabled}
                  onClick={() => updateAnswer(editingCustom ? answer : "custom:")}
                >
                  {t("composer.writingGuide.custom")}
                </button>
              ) : null}
            </div>
          ) : null}
          {question.kind === "text" || editingCustom ? (
            <label className="writing-guide-text-field">
              <span>{writingGuideText(question.kind === "text"
                ? `composer.writingGuide.questions.${question.key}.fieldLabel`
                : "composer.writingGuide.customLabel")}</span>
              <textarea
                autoFocus={question.kind === "text" || editingCustom}
                disabled={disabled}
                value={question.kind === "text" ? (answer === "__ai__" ? "" : answer) : answer.slice("custom:".length)}
                placeholder={writingGuideText(question.kind === "text"
                  ? `composer.writingGuide.questions.${question.key}.placeholder`
                  : "composer.writingGuide.customLabel")}
                onChange={(event) => updateAnswer(question.kind === "text" ? event.currentTarget.value : `custom:${event.currentTarget.value}`)}
              />
            </label>
          ) : null}
          {question.kind === "text" ? (
            <button
              type="button"
              className={`writing-guide-ai-option${answer === "__ai__" ? " is-selected" : ""}`}
              aria-pressed={answer === "__ai__"}
              disabled={disabled}
              onClick={() => updateAnswer(answer === "__ai__" ? "" : "__ai__")}
            >
              <Sparkles size={13} aria-hidden="true" />
              {writingGuideText(`composer.writingGuide.questions.${question.key}.letAi`)}
            </button>
          ) : null}
          <footer className="writing-guide-footer">
            <button type="button" className="writing-guide-secondary" onClick={onClose}>{t("composer.writingGuide.saveAndClose")}</button>
            <div>
              <button type="button" className="writing-guide-secondary" disabled={disabled || value.step === 0} onClick={previous}>
                <ChevronLeft size={14} aria-hidden="true" />
                {t("common.back")}
              </button>
              <button type="button" className="writing-guide-primary" disabled={disabled || !isAnswerComplete(answer)} onClick={next}>
                {value.step === QUESTIONS.length - 1 ? t("composer.writingGuide.review") : t("common.continue")}
                {value.step < QUESTIONS.length - 1 ? <ChevronRight size={14} aria-hidden="true" /> : null}
              </button>
            </div>
          </footer>
        </div>
      ) : (
        <div className="writing-guide-review">
          {hasRevisedBrief ? <p>{t("composer.writingGuide.revisedBriefNotice")}</p> : <dl>
            {WRITING_GUIDE_ANSWER_KEYS.map((key, index) => (
              <div key={key}>
                <dt>{writingGuideText(`composer.writingGuide.fields.${key}`, key)}</dt>
                <dd>{writingGuideAnswerLabel(key, value.answers[key] ?? "")}</dd>
                <button type="button" className="writing-guide-edit" disabled={disabled || refining} onClick={() => onChange({ ...value, stage: "questions", step: index })}>
                  {t("composer.writingGuide.edit")}
                </button>
              </div>
            ))}
          </dl>}
          <label className="writing-guide-text-field">
            <span>{t("composer.writingGuide.revisionLabel")}</span>
            <textarea
              disabled={disabled || refining}
              value={value.revision}
              placeholder={t("composer.writingGuide.revisionPlaceholder")}
              onChange={(event) => onChange({ ...value, revision: event.currentTarget.value })}
            />
          </label>
          <div className="writing-guide-refine-row">
            <button type="button" className="writing-guide-secondary" disabled={disabled || refining || !value.revision.trim()} onClick={() => { void refine(); }}>
              {refining ? <LoaderCircle className="animate-spin" size={14} aria-hidden="true" /> : <Sparkles size={14} aria-hidden="true" />}
              {refining ? t("composer.writingGuide.refining") : t("composer.writingGuide.refine")}
            </button>
            {error || localError ? <p role="alert">{error ?? localError}</p> : null}
          </div>
          <label className="writing-guide-text-field">
            <span>{t("composer.writingGuide.finalBrief")}</span>
            <textarea
              className="writing-guide-final-brief"
              disabled={disabled || refining}
              value={currentBrief}
              onChange={(event) => onChange({ ...value, refinedBrief: event.currentTarget.value })}
            />
          </label>
          {additionalPrompt.trim() ? <p className="writing-guide-existing-draft">{t("composer.writingGuide.existingDraftIncluded")}</p> : null}
          <footer className="writing-guide-footer">
            <button type="button" className="writing-guide-secondary" disabled={disabled || refining} onClick={onClose}>{t("composer.writingGuide.saveAndClose")}</button>
            <div>
              <button type="button" className="writing-guide-secondary" disabled={disabled || refining} onClick={previous}>
                <ChevronLeft size={14} aria-hidden="true" />
                {t("composer.writingGuide.backToQuestions")}
              </button>
              <button type="button" className="writing-guide-primary" disabled={disabled || refining || !currentBrief.trim()} onClick={() => onConfirm(currentBrief)}>
                {t("composer.writingGuide.confirmAndCreate")}
              </button>
            </div>
          </footer>
        </div>
      )}
    </section>
  );
}

function isAnswerComplete(answer: string): boolean {
  return answer === "__ai__" || (answer.startsWith("custom:") ? Boolean(answer.slice("custom:".length).trim()) : Boolean(answer.trim()));
}

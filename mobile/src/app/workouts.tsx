import { useEffect, useRef, useState } from "react";

import { ThemedText } from "@/components/themed-text";
import {
  Action,
  Feedback,
  Panel,
  TrainingScreen,
} from "@/components/training-ui";
import WorkoutBuilder from "@/components/workout-builder";
import { errorMessage, localId } from "@/sessions/localFiles";
import { canUseBluetooth, usePergConnection } from "@/telemetry/pergConnection";
import { newPiece, type Piece, type Plan, validatePlan } from "@/workouts/plan";
import { readPlans, savePlan } from "@/workouts/storage";
type Draft = Omit<Plan, "pieces"> & { pieces: (Piece & { key: string })[] };

export default function WorkoutsScreen() {
  const perg = usePergConnection();
  const [plans, setPlans] = useState<Plan[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [feedback, setFeedback] = useState({ text: "", error: false });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const [saveTemplate, setSaveTemplate] = useState(false);

  useEffect(() => {
    let active = true;
    void readPlans()
      .then((saved) => {
        if (active) setPlans(saved);
      })
      .catch((error: unknown) => {
        if (active)
          setFeedback({
            error: true,
            text: errorMessage(error, "Could not open saved workouts."),
          });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  function editPlan(plan?: Plan) {
    setFeedback({ text: "", error: false });
    setDraft({
      id: plan?.id ?? localId(),
      name: plan?.name ?? "",
      pieces: (plan?.pieces ?? [newPiece()]).map((piece) => ({
        ...piece,
        key: localId(),
      })),
    });
    setSaveTemplate(false);
  }

  if (!draft) {
    return (
      <TrainingScreen key="workouts" title="Workout">
        <Action primary onPress={() => editPlan()} disabled={loading}>
          Start workout
        </Action>
        <ThemedText accessibilityRole="header" type="smallBold">
          My Templates
        </ThemedText>
        {plans.map((plan) => (
          <Panel key={plan.id}>
            <Action
              onPress={() => editPlan(plan)}
              label={`Open workout ${plan.name}`}
            >
              {plan.name}
            </Action>
            <ThemedText type="small" themeColor="textSecondary">
              {plan.pieces.length}{" "}
              {plan.pieces.length === 1 ? "piece" : "pieces"}
            </ThemedText>
          </Panel>
        ))}
        <Feedback error={feedback.error}>
          {feedback.text ||
            (loading
              ? "Loading workouts…"
              : plans.length === 0
                ? "Saved workouts will appear here."
                : "")}
        </Feedback>
      </TrainingScreen>
    );
  }

  const { pieces } = draft;
  const validation = validatePlan(pieces);
  const locked = saving || perg.transferring;

  function changePieces(next: Draft["pieces"]) {
    setDraft((previous) =>
      previous ? { ...previous, pieces: next } : previous,
    );
    setFeedback({ text: "", error: false });
  }

  function changePiece(index: number, changes: Partial<Piece>) {
    changePieces(
      pieces.map((piece, position) =>
        position === index ? { ...piece, ...changes } : piece,
      ),
    );
  }

  async function save() {
    if (!validation.line || !draft?.name.trim() || busy.current) return;
    busy.current = true;
    setSaving(true);
    const saved = {
      id: draft.id,
      name: draft.name.trim(),
      pieces: draft.pieces.map(({ kind, target, rest }) => ({
        kind,
        target: target.trim(),
        rest: rest.trim(),
      })),
    };
    setFeedback({ text: "Saving workout…", error: false });
    try {
      setPlans(await savePlan(saved));
      setFeedback({ text: `Saved “${saved.name}”.`, error: false });
    } catch (error) {
      setFeedback({
        text: errorMessage(error, "Could not save the workout. Try again."),
        error: true,
      });
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  async function transfer(payload: string) {
    if (busy.current) return;
    busy.current = true;
    try {
      const armed = await perg.transfer(
        payload,
        (text) => setFeedback({ text, error: false }),
        payload === "W1" ? undefined : draft?.name.trim() || "PERG workout",
      );
      // Save the workout as a reusable template if requested.
      if (payload !== "W1" && saveTemplate && draft) {
        if (draft.name.trim()) {
          const saved = {
            id: draft.id,
            name: draft.name.trim(),
            pieces: draft.pieces.map(({ kind, target, rest }) => ({
              kind,
              target: target.trim(),
              rest: rest.trim(),
            })),
          };

          try {
            setPlans(await savePlan(saved));
          } catch (error) {
            setFeedback({
              text: `Workout sent to PERG, but could not save template: ${errorMessage(
                error,
                "Unknown error",
              )}`,
              error: true,
            });
            return;
          }
        }
      }
      setFeedback({
        text:
          payload === "W1"
            ? "The monitor cleared its workout."
            : armed
              ? "Ready. Tap START on the monitor and keep DragonSense open to save the workout automatically."
              : "Sent. Tap WORKOUT OFF, then START on this monitor. Keep DragonSense open to save the workout automatically.",
        error: false,
      });
    } catch (error) {
      setFeedback({
        text: errorMessage(error, "Could not contact the monitor. Try again."),
        error: true,
      });
    } finally {
      busy.current = false;
    }
  }

  return (
    <TrainingScreen key="builder" title="New Workout">
      <Action
        disabled={locked}
        onPress={() => {
          setDraft(null);
          setFeedback({ text: "", error: false });
        }}
      >
        Back to Workouts
      </Action>
      <WorkoutBuilder
        draftName={draft.name}
        pieces={pieces}
        validation={validation}
        locked={locked}
        saveTemplate={saveTemplate}
        onSaveTemplateChange={setSaveTemplate}
        onNameChange={(name) => {
          setDraft({ ...draft, name });
          setFeedback({ text: "", error: false });
        }}
        onChangePieces={changePieces}
        onChangePiece={changePiece}
        perg={perg}
      />

      {canUseBluetooth ? (
        <>
          <Action
            primary
            disabled={locked || !validation.line}
            onPress={() => {
              if (validation.line) void transfer(validation.line);
            }}
          >
            Send to Perg
          </Action>
        </>
      ) : (
        <Feedback>
          Sending a workout to the Perg requires the native DragonSense
          development build.
        </Feedback>
      )}
      <Feedback error={feedback.error}>{feedback.text}</Feedback>
    </TrainingScreen>
  );
}

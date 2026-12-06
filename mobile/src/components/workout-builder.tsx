import { useState, type ReactNode } from "react";
import {
  Platform,
  Pressable,
  StyleSheet,
  Switch,
  TextInput,
  View,
} from "react-native";

import { ThemedText } from "@/components/themed-text";
import { Action, Feedback, Panel, Reading } from "@/components/training-ui";
import { useTheme } from "@/hooks/use-theme";
import { localId } from "@/sessions/localFiles";
import { usePergConnection } from "@/telemetry/pergConnection";
import {
  formatDuration,
  MAX_PIECES,
  newPiece,
  validatePlan,
  type Piece,
} from "@/workouts/plan";
import ConnectBTE from "./connect-bte";

const TIME_KEYBOARD =
  Platform.OS === "ios" ? "numbers-and-punctuation" : "default";

type PieceWithKey = Piece & { key: string };
type Validation = ReturnType<typeof validatePlan>;

type Section = "connect" | "create-workout" | "monitor" | null;
type WorkoutType = "continuous" | "constant" | "variable";

type Props = {
  draftName: string;
  pieces: PieceWithKey[];
  validation: Validation;
  locked: boolean;
  saveTemplate: boolean;
  onSaveTemplateChange: (value: boolean) => void;
  onNameChange: (name: string) => void;
  onChangePieces: (pieces: PieceWithKey[]) => void;
  onChangePiece: (index: number, changes: Partial<Piece>) => void;
  perg: ReturnType<typeof usePergConnection>;
};

function BuilderSection({
  title,
  isOpen,
  onToggle,
  children,
}: {
  title: string;
  isOpen: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <Panel>
      <Pressable
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityState={{ expanded: isOpen }}
        style={styles.sectionHeader}
      >
        <ThemedText>{title}</ThemedText>
        <ThemedText themeColor="textSecondary">{isOpen ? "−" : "+"}</ThemedText>
      </Pressable>

      {isOpen && <View style={styles.sectionContent}>{children}</View>}
    </Panel>
  );
}

export default function WorkoutBuilder({
  draftName,
  pieces,
  validation,
  locked,
  saveTemplate,
  onSaveTemplateChange,
  onNameChange,
  onChangePieces,
  onChangePiece,
  perg,
}: Props) {
  const theme = useTheme();

  const [openSection, setOpenSection] = useState<Section>(
    perg.state === "connected" ? "create-workout" : "connect",
  );
  const [workoutType, setWorkoutType] = useState<WorkoutType>("variable");
  function toggleSection(section: Exclude<Section, null>) {
    setOpenSection((current) => (current === section ? null : section));
  }

  const inputStyle = [
    styles.input,
    {
      color: theme.text,
      backgroundColor: theme.background,
      borderColor: theme.backgroundSelected,
    },
  ];

  function formatTime(value: string) {
    const digits = value.replace(/\D/g, "").slice(0, 4);

    if (digits.length <= 2) {
      return digits;
    }

    return `${digits.slice(0, -2)}:${digits.slice(-2)}`;
  }

  return (
    <>
      {/* CONNECT PERG */}
      <BuilderSection
        title={
          perg.state === "connected" ? "Connected to PERG" : "Connect PERG"
        }
        isOpen={openSection === "connect"}
        onToggle={() => toggleSection("connect")}
      >
        <ConnectBTE perg={perg} />
      </BuilderSection>

      {/* CREATE WORKOUT */}
      <BuilderSection
        title="Create Workout"
        isOpen={openSection === "create-workout"}
        onToggle={() => toggleSection("create-workout")}
      >
        {/* Workout type */}
        <ThemedText type="small">Workout type</ThemedText>

        <View style={styles.options}>
          <View style={styles.option}>
            <Action
              selected={workoutType === "continuous"}
              onPress={() => setWorkoutType("continuous")}
            >
              Continuous
            </Action>
          </View>

          <View style={styles.option}>
            <Action
              selected={workoutType === "constant"}
              onPress={() => setWorkoutType("constant")}
            >
              Constant
            </Action>
          </View>

          <View style={styles.option}>
            <Action
              selected={workoutType === "variable"}
              onPress={() => setWorkoutType("variable")}
            >
              Variable
            </Action>
          </View>
        </View>

        {/* Workout Pieces */}
        {pieces.map((piece, index) => {
          const number = index + 1;

          return (
            <Panel key={piece.key}>
              <View style={styles.header}>
                <ThemedText
                  accessibilityRole="header"
                  type="smallBold"
                  style={styles.heading}
                >
                  Piece {number}
                </ThemedText>

                <Action
                  label={`Duplicate piece ${number}`}
                  disabled={locked || pieces.length >= MAX_PIECES}
                  onPress={() =>
                    onChangePieces([
                      ...pieces.slice(0, number),
                      { ...piece, key: localId() },
                      ...pieces.slice(number),
                    ])
                  }
                >
                  Duplicate
                </Action>

                <Action
                  label={`Remove piece ${number}`}
                  disabled={locked || pieces.length === 1}
                  onPress={() =>
                    onChangePieces(
                      pieces.filter(({ key }) => key !== piece.key),
                    )
                  }
                >
                  Remove
                </Action>
              </View>

              {/* Time / distance selection */}
              <View style={styles.row}>
                <View style={styles.segment}>
                  <Action
                    label={`Piece ${number} time`}
                    selected={piece.kind === "T"}
                    disabled={locked}
                    onPress={() => {
                      if (piece.kind !== "T") {
                        onChangePiece(index, {
                          kind: "T",
                          target: "4:00",
                        });
                      }
                    }}
                  >
                    Time
                  </Action>
                </View>

                <View style={styles.segment}>
                  <Action
                    label={`Piece ${number} distance`}
                    selected={piece.kind === "D"}
                    disabled={locked}
                    onPress={() => {
                      if (piece.kind !== "D") {
                        onChangePiece(index, {
                          kind: "D",
                          target: "500",
                        });
                      }
                    }}
                  >
                    Distance
                  </Action>
                </View>
              </View>

              {/* Target and rest fields */}
              <View style={styles.fields}>
                <View style={styles.field}>
                  <ThemedText type="smallBold">
                    {piece.kind === "T"
                      ? "Target time (m:ss or s)"
                      : "Target distance (m)"}
                  </ThemedText>

                  <TextInput
                    accessibilityLabel={`Piece ${number} target ${piece.kind === "T" ? "time" : "distance"}`}
                    keyboardType={
                      piece.kind === "D" ? "number-pad" : "number-pad"
                    }
                    autoCorrect={false}
                    editable={!locked}
                    style={inputStyle}
                    value={
                      piece.kind === "T"
                        ? formatTime(piece.target)
                        : piece.target
                    }
                    onChangeText={(target) =>
                      onChangePiece(index, {
                        target:
                          piece.kind === "T" ? formatTime(target) : target,
                      })
                    }
                  />

                  <Feedback error>{validation.errors[index].target}</Feedback>
                </View>

                <View style={styles.field}>
                  <ThemedText type="smallBold">
                    Rest after (m:ss or s)
                  </ThemedText>

                  <TextInput
                    accessibilityLabel={`Piece ${number} rest after`}
                    keyboardType={TIME_KEYBOARD}
                    autoCorrect={false}
                    editable={!locked}
                    style={inputStyle}
                    placeholder="0:00"
                    placeholderTextColor={theme.textSecondary}
                    value={formatTime(piece.rest)}
                    onChangeText={(rest) =>
                      onChangePiece(index, { rest: formatTime(rest) })
                    }
                  />

                  <Feedback error>{validation.errors[index].rest}</Feedback>
                </View>
              </View>

              {number === pieces.length && (
                <Feedback>
                  The monitor skips rest after the final piece.
                </Feedback>
              )}
            </Panel>
          );
        })}

        {/* Add piece */}
        <Action
          disabled={locked || pieces.length >= MAX_PIECES}
          onPress={() =>
            onChangePieces([...pieces, { ...newPiece(), key: localId() }])
          }
        >
          Add piece
        </Action>

        {/* Plan summary */}
        <Panel>
          <ThemedText accessibilityRole="header" type="smallBold">
            Plan summary
          </ThemedText>

          <Reading label="Pieces" value={`${pieces.length} / ${MAX_PIECES}`} />

          <Reading
            label="Time-based work"
            value={
              validation.summary ? formatDuration(validation.summary.time) : "—"
            }
          />

          <Reading
            label="Distance-based work"
            value={
              validation.summary ? `${validation.summary.distance} m` : "—"
            }
          />

          <Reading
            label="Rest between pieces"
            value={
              validation.summary ? formatDuration(validation.summary.rest) : "—"
            }
          />
        </Panel>

        {!draftName.trim() && (
          <Feedback>Enter a name to save this plan.</Feedback>
        )}

        {/* Save workout */}
        <View style={styles.switchRow}>
          <View style={styles.switchLabel}>
            <ThemedText type="smallBold">Save as template</ThemedText>
          </View>

          <Switch
            value={saveTemplate}
            onValueChange={onSaveTemplateChange}
            disabled={locked || !validation.line || !draftName.trim()}
          />
        </View>
        {/* Workout Name */}
        <ThemedText type="small" themeColor="textSecondary">
          Workout name
        </ThemedText>

        <TextInput
          accessibilityLabel="Workout name"
          editable={!locked}
          maxLength={80}
          style={inputStyle}
          placeholder="e.g. Mixed intervals"
          placeholderTextColor={theme.textSecondary}
          value={draftName}
          onChangeText={onNameChange}
        />
      </BuilderSection>

      {/* MONITOR VIEW */}
      <BuilderSection
        title="Monitor View"
        isOpen={openSection === "monitor"}
        onToggle={() => toggleSection("monitor")}
      >
        <ThemedText themeColor="textSecondary">
          WIP Monitor Settings will appear here.
        </ThemedText>
      </BuilderSection>
    </>
  );
}

const styles = StyleSheet.create({
  sectionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    minHeight: 40,
  },
  sectionContent: {
    gap: 12,
  },
  options: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  option: {
    flex: 1,
    minWidth: 90,
  },
  input: {
    minHeight: 48,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderRadius: 10,
    fontSize: 16,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
  },
  heading: {
    flexGrow: 1,
  },
  row: {
    flexDirection: "row",
    gap: 4,
  },
  segment: {
    flex: 1,
  },
  fields: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  field: {
    flex: 1,
    minWidth: 136,
    gap: 4,
  },
  switchRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
  },
  switchLabel: {
    flex: 1,
    gap: 4,
  },
});

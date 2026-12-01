import { Action, Feedback } from "@/components/training-ui";
import { canUseBluetooth, usePergConnection } from "@/telemetry/pergConnection";

type ConnectBTEProps = {
  perg: ReturnType<typeof usePergConnection>;
};

export default function ConnectBTE({ perg }: ConnectBTEProps) {
  const { state } = perg;

  return (
    <>
      <Feedback>
        {canUseBluetooth
          ? perg.status
          : "Connect to your PERG to receive workout data."}
      </Feedback>

      {canUseBluetooth && (
        <Action
          primary={state === "idle"}
          disabled={state === "closing" || perg.transferring}
          onPress={
            state === "idle"
              ? perg.connectLive
              : () => void perg.disconnectLive()
          }
        >
          {state === "idle"
            ? "Connect"
            : state === "connecting"
              ? "Cancel connection"
              : state === "closing"
                ? "Disconnecting..."
                : "Disconnect"}
        </Action>
      )}
    </>
  );
}

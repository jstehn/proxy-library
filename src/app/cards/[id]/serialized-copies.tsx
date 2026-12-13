import {
  formatSerial,
  MAX_REAL_LOCATION_LENGTH,
  MAX_SERIAL_NUMBER,
  type SerializedCopyRow,
} from "@/modules/collection/real";
import {
  addSerializedCopyAction,
  removeSerializedCopyAction,
  setSerializedCopyLocationAction,
} from "@/app/collection/real/actions";
import type { Finish } from "@/shared/mtg";
import { Badge } from "@/ui/badge";
import { ConfirmButton } from "@/ui/confirm-button";

// Individual serialized copies for a serialized printing (ADR 0011 option b, Task #68).

const FINISH_LABELS: Record<Finish, string> = {
  nonfoil: "Nonfoil",
  foil: "Foil",
  etched: "Etched",
};

const small = "rounded-md border border-line px-2 py-1 text-sm tabular-nums";

export function SerializedCopiesSection(props: {
  printingId: string;
  finishes: readonly Finish[];
  copies: readonly SerializedCopyRow[];
}) {
  const defaultFinish = props.finishes[0] ?? "foil";

  return (
    <div className="flex flex-col gap-3 text-sm">
      {props.copies.length === 0 ? (
        <p className="text-muted text-xs">No serialized copies recorded yet.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {props.copies.map((copy) => {
            const label = formatSerial(copy.serialNumber, copy.maxSerial);
            return (
              <li key={copy.id} className="flex flex-col gap-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="amber" className="font-mono">
                    {label}
                  </Badge>
                  {props.finishes.length > 1 && (
                    <span className="text-muted text-xs">{FINISH_LABELS[copy.finish]}</span>
                  )}
                  <form
                    action={setSerializedCopyLocationAction}
                    className="flex items-center gap-1.5"
                  >
                    <input type="hidden" name="printingId" value={props.printingId} />
                    <input type="hidden" name="copyId" value={copy.id} />
                    <input
                      type="text"
                      name="location"
                      maxLength={MAX_REAL_LOCATION_LENGTH}
                      defaultValue={copy.location ?? ""}
                      key={copy.location ?? ""}
                      placeholder="Binder A, Safe…"
                      aria-label={`Location for ${label}`}
                      className={`${small} w-40 bg-transparent text-xs`}
                    />
                    <button type="submit" className={`${small} text-xs`}>
                      Save location
                    </button>
                  </form>
                  <form action={removeSerializedCopyAction}>
                    <input type="hidden" name="printingId" value={props.printingId} />
                    <input type="hidden" name="copyId" value={copy.id} />
                    <ConfirmButton
                      variant="secondary"
                      size="sm"
                      question={`Remove serialized copy ${label} from your real collection?`}
                      confirmLabel="Remove"
                    >
                      Remove
                    </ConfirmButton>
                  </form>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <form action={addSerializedCopyAction} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="printingId" value={props.printingId} />
        {props.finishes.length === 1 ? (
          <input type="hidden" name="finish" value={defaultFinish} />
        ) : (
          <select
            name="finish"
            defaultValue={defaultFinish}
            aria-label="Serialized copy finish"
            className={`${small} bg-transparent`}
          >
            {props.finishes.map((finish) => (
              <option key={finish} value={finish}>
                {FINISH_LABELS[finish]}
              </option>
            ))}
          </select>
        )}
        <span className="font-mono">#</span>
        <input
          type="number"
          name="serialNumber"
          min={1}
          max={MAX_SERIAL_NUMBER}
          required
          placeholder="127"
          aria-label="Serial number"
          className={`${small} w-20 bg-transparent`}
        />
        <span className="font-mono">/</span>
        <input
          type="number"
          name="maxSerial"
          min={1}
          max={MAX_SERIAL_NUMBER}
          required
          placeholder="500"
          aria-label="Maximum serial number"
          className={`${small} w-20 bg-transparent`}
        />
        <input
          type="text"
          name="location"
          maxLength={MAX_REAL_LOCATION_LENGTH}
          placeholder="Location (optional)"
          aria-label="Location for new serialized copy"
          className={`${small} w-40 bg-transparent text-xs`}
        />
        <button type="submit" className={small}>
          Add serialized copy
        </button>
      </form>
    </div>
  );
}

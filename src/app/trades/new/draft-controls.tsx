"use client";
import { proposeDraftFields, type Draft } from "../draft";
import { proposeTradeAction } from "../actions";
import { Button } from "@/ui/button";
import { Textarea } from "@/ui/field";

/** Sends the current client draft state to `proposeTradeAction` alongside the optional message. */
export function ProposeForm(props: { draft: Draft; isCounter: boolean }) {
  function submit(formData: FormData) {
    for (const [key, value] of proposeDraftFields(props.draft)) {
      formData.set(key, value);
    }
    return proposeTradeAction(formData);
  }
  return (
    <form action={submit} className="flex flex-col gap-2">
      <Textarea
        name="message"
        rows={2}
        maxLength={300}
        placeholder="A message (optional)"
        aria-label="Message"
      />
      <div>
        <Button type="submit">{props.isCounter ? "Send counter-offer" : "Propose trade"}</Button>
      </div>
    </form>
  );
}

import { ActivityList } from "@/app/_components/activity-list";
import type { FeedItem } from "@/modules/activity";
import { Card } from "@/ui/card";

/** Recent player activity, shown only when the player's stats visibility allows it. */
export function ProfileHistory(props: { items: readonly FeedItem[] | null }) {
  if (props.items === null) return null;
  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-medium">Recent activity</h2>
      <Card padding="md">
        <ActivityList items={props.items} />
      </Card>
    </section>
  );
}

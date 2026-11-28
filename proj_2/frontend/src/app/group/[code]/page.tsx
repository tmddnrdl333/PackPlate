import { GroupSession } from "@/components/GroupSession";
import { PageShell } from "@/components/PageShell";
import { normalizeCode } from "@/lib/groupSessions";

// Project 3, M1: a shared group session. Backed by /group-sessions/<code>.
export default async function GroupSessionPage(
  props: PageProps<"/group/[code]">,
) {
  const { code } = await props.params;
  return (
    <PageShell
      title="Eat as a Group"
      lede="Everyone adds their own restrictions from their own phone. Results update as people join."
    >
      {/* Real codes are plain letters and digits; anything else shows "not found". */}
      <GroupSession code={normalizeCode(code)} />
    </PageShell>
  );
}

import { GroupBuilder } from "@/components/GroupBuilder";
import { PageShell } from "@/components/PageShell";
import { StartGroup } from "@/components/StartGroup";

// Eat as a Group: several people's diets checked against every location.
// Backed by POST /filters/group.
// StartGroup (Project 3, M1) leads to a shared session at /group/<code>,
// where each person joins from their own phone.
export default function GroupPage() {
  return (
    <PageShell
      title="Eat as a Group"
      lede="Add everyone’s allergies and diets. PackPlate finds a location where each person has something to eat."
    >
      <StartGroup />
      <GroupBuilder />
    </PageShell>
  );
}

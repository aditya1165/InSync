// My work (InSync layout): the task-specific catch-up. The person picks one of their tasks from cards and
// starts the catch-up with "Catch me up"; a task with a saved view shows that view straight away.
import { CatchUp } from './CatchUp.tsx';

export function MyWork() {
  return <CatchUp heading="nav.my_work" picker="cards" autoStart={false} />;
}

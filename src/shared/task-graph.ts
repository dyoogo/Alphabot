/**
 * Task graph helpers shared by the backend and the interface. A task's dependencies are fixed when
 * it is created and must already exist, so the graph is acyclic by construction.
 */
import type { ProjectTask } from "./ipc";

export type PendingDependency = { id: string; status: ProjectTask["status"] | "missing" };
/** Dependencies of `task` that are not accepted yet ("missing" if the task no longer exists). */
export function pendingDependencies(
  task: Pick<ProjectTask, "dependsOn">,
  tasks: ProjectTask[],
): PendingDependency[] {
  return (task.dependsOn ?? []).flatMap((id): PendingDependency[] => {
    const dep = tasks.find((other) => other.id === id);
    if (!dep) return [{ id, status: "missing" }];
    return dep.status === "accepted" ? [] : [{ id, status: dep.status }];
  });
}

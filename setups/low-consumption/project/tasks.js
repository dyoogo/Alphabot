export function createTask(id, title) {
  if (typeof id !== "string" || !id.trim()) throw new TypeError("ID obrigatório");
  if (typeof title !== "string" || !title.trim()) throw new TypeError("Título obrigatório");
  return { id: id.trim(), title: title.trim(), done: false };
}

export function completeTask(tasks, id) {
  if (!tasks.some((task) => task.id === id)) throw new RangeError("Tarefa inexistente");
  return tasks.map((task) => (task.id === id ? { ...task, done: true } : { ...task }));
}

export function summarizeTasks(tasks) {
  const done = tasks.filter((task) => task.done).length;
  return { total: tasks.length, done, pending: tasks.length - done };
}

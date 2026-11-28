import assert from "node:assert/strict";
import test from "node:test";
import { completeTask, createTask, summarizeTasks } from "./tasks.js";

test("cria tarefa normalizando espaços", () => {
  assert.deepEqual(createTask(" a ", " Testar "), { id: "a", title: "Testar", done: false });
});
test("rejeita ID e título vazios ou de tipo inválido", () => {
  for (const value of ["", "  ", null, 1]) {
    assert.throws(() => createTask(value, "Título"), TypeError);
    assert.throws(() => createTask("a", value), TypeError);
  }
});
test("conclui somente a tarefa selecionada sem mutar a entrada", () => {
  const tasks = [createTask("a", "Primeira"), createTask("b", "Segunda")];
  const frozen = Object.freeze(tasks.map(Object.freeze));
  const result = completeTask(frozen, "a");
  assert.equal(result[0].done, true);
  assert.equal(result[1].done, false);
  assert.equal(frozen[0].done, false);
});
test("concluir novamente mantém o resultado", () => {
  const tasks = [createTask("a", "Primeira")];
  assert.deepEqual(completeTask(completeTask(tasks, "a"), "a"), completeTask(tasks, "a"));
});
test("informa tarefa inexistente", () => {
  assert.throws(() => completeTask([], "x"), RangeError);
});
test("resume listas vazias e mistas", () => {
  assert.deepEqual(summarizeTasks([]), { total: 0, done: 0, pending: 0 });
  assert.deepEqual(summarizeTasks([{ done: true }, { done: false }]), {
    total: 2,
    done: 1,
    pending: 1,
  });
});

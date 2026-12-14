import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ForegroundAdmission } from '../src/scope.ts';

const generation = {run:'run-a', generation:4};
const accepted = {execution:{kind:'task', phase:'accepted', terminal:false, id:'new'}};

function fixture() {
  const guard = new ForegroundAdmission();
  const task = new AbortController();
  const worker = {
    live: {id:'original', run:generation.run},
    activeTask() { return this.live; },
    yielded: 0,
    yieldToForeground(reason, mode) {
      assert.equal(mode, 'pause');
      this.yielded++;
      this.live = null;
      task.abort(new Error('yielded'));
    },
  };
  const dispatch = (send, current = () => generation) => guard.dispatch(worker, generation, current, send);
  return { guard, task, worker, dispatch };
}

test('an invalid now action leaves the original work intact and releases the next decision', async () => {
  const {guard, task, worker, dispatch} = fixture();
  const rpc = Promise.withResolvers();
  const request = dispatch(() => rpc.promise);
  let writes = 0;
  const next = guard.wait(task.signal).then(() => writes++);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(writes, 0);
  rpc.resolve({failed:true, text:'follow needs a name'});
  assert.equal((await request).failed, true);
  await next;
  assert.equal(writes, 1);
  for (const receipt of [{}, {...accepted,failed:true}, {execution:{...accepted.execution,terminal:true}},
    {execution:{...accepted.execution,phase:'rejected'}}, {execution:{...accepted.execution,kind:'observation'}}]) {
    await dispatch(async () => receipt);
  }
  await assert.rejects(dispatch(async () => {throw Error('RPC failed');}), /RPC failed/);
  await guard.wait(task.signal);
  assert.equal(worker.yielded, 0);
});

test('accepted now action pauses once before another worker decision can write', async () => {
  for (const phase of ['accepted', 'running']) {
    const {guard, task, worker, dispatch} = fixture();
    const send = async () => ({execution:{...accepted.execution,phase}});
    const requests = [dispatch(send), dispatch(send)];
    const next = guard.wait(task.signal);
    await Promise.all(requests);
    await assert.rejects(next,/yielded/);
    assert.equal(worker.yielded, 1);
  }
});

test('late native receipts cannot interrupt replacement work or another body generation', async () => {
  for (const state of [undefined, {...generation,generation:5}, {...generation,run:'run-b'}, generation]) {
    const {worker, dispatch} = fixture();
    await dispatch(async () => {
      if (state === generation) worker.live = {...worker.live, id:'replacement'};
      return accepted;
    }, () => state);
    assert.equal(worker.yielded, 0);
  }
});

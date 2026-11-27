import test from 'node:test';
import assert from 'node:assert/strict';
import { CoalescingCheckpoint } from './checkpoint.mjs';
test('concurrent changes wait until the latest snapshot is durable without rewriting every call', async()=>{
 let release;const gate=new Promise(resolve=>{release=resolve;});let value=1;const writes=[];
 const checkpoint=new CoalescingCheckpoint(async()=>{writes.push(value);if(writes.length===1)await gate;});
 const first=checkpoint.changed();value=2;const second=checkpoint.changed();value=3;const third=checkpoint.changed();
 let completed=false;third.then(()=>{completed=true;});await Promise.resolve();assert.equal(completed,false);
 release();await Promise.all([first,second,third]);assert.deepEqual(writes,[1,3]);
 value=4;await checkpoint.changed();assert.deepEqual(writes,[1,3,4]);
});
test('failed persistence rejects callers and can be retried', async()=>{
 let fail=true;let writes=0;const checkpoint=new CoalescingCheckpoint(async()=>{writes++;if(fail)throw new Error('disk unavailable');});
 await assert.rejects(checkpoint.changed(),/disk unavailable/);fail=false;await checkpoint.changed();assert.equal(writes,2);
});

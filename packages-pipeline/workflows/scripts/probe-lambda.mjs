import {exec,EnvCapability} from '@here.build/arrival';
import {z} from 'zod';
let captured;
const cap=EnvCapability.define('probe/export',{
 configuration:{ prefix:z.string() },
 symbols:(symbol,s)=>({
  'probe/value':symbol.rosetta`probe/value: config`({input:[],output:[s.string]},function(){return this.configuration.prefix}),
  'probe/export':symbol.rosetta`probe/export: capture callback`({input:[s.procedure()],output:[s.undefinedResult]},function(fn){captured=fn;})
 })
});
await exec('(probe/export (lambda (x) (string-append (probe/value) x)))',{capabilities:[cap],config:{prefix:'ok:'}});
console.log(await captured('test'));

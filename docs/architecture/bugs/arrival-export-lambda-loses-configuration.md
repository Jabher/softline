# Arrival: экспортированная через exec Scheme-лямбда теряет configuration capability

Приоритет: блокирует обычный JS-host сценарий «скомпилировать workflow один раз,
затем вызывать `await workflow(input)` для разных документов».

## Окружение

- Дата воспроизведения: 2026-11-26.
- Node.js v26.13.1, macOS.
- Локальный `@here.build/arrival` 0.10.4, подключён через
  `link:../../../arrival/packages/arrival` из `softline-forge/packages-pipeline/workflows`.
- HEAD checkout Arrival: `bdabd359717230e7ea92e81e5588e683ca39d515`.
- Checkout содержит незакоммиченные изменения: это **не** утверждение о чистом HEAD
  или опубликованном npm-пакете. Во время исследования выполнена локальная сборка
  `pnpm --filter @here.build/arrival build`; проблема сохранилась.
- Zod в потребителе закреплён на 4.5.4, как в локальном Arrival.
- Репродукция не использует сеть, модели, .env, секреты или Restate.

## Минимальное воспроизведение

Из корня softline-forge:

```sh
node packages-pipeline/workflows/scripts/repro-arrival-export-configuration.mjs
```

Полный код (можно поместить в пакет с зависимостями Arrival и Zod):

```js
import assert from 'node:assert/strict';
import { EnvCapability, exec } from '@here.build/arrival';
import { z } from 'zod';

const capability = EnvCapability.define('repro/export-configuration', {
  configuration: { prefix: z.string() },
  symbols: (symbol, s) => ({
    'repro/prefix': symbol.rosetta`repro/prefix: read this run's configuration`(
      { input: [], output: [s.string] },
      function () { return this.configuration.prefix; },
    ),
  }),
});
const options = {
  capabilities: [capability],
  config: { prefix: 'hello:' },
};

// Контроль: то же чтение configuration внутри exec успешно.
const direct = await exec('(string-append (repro/prefix) "world")', options);
assert.equal(direct.at(-1), 'hello:world');

// Экспорт — функция, но вызов после exec теряет configuration.
const values = await exec(
  '(lambda (name) (string-append (repro/prefix) name))',
  options,
);
const fn = values.at(-1);
assert.equal(typeof fn, 'function');
assert.equal(await fn('world'), 'hello:world');
```

## Ожидаемое поведение

`fn` вызывается из JS как обычная асинхронная функция. Вызванная из неё capability
видит configuration исходного исполнения: результат `hello:world`.
Настройки разных экспортированных workflow не должны смешиваться.

Если публичный API намеренно не поддерживает такой экспорт с сохранением контекста,
нужны явный контракт/диагностика и поддержанный способ экспорта долговечного callable.
Текущий результат — поздний TypeError вместо понятной ошибки границы исполнения.

## Фактическое поведение

Контроль проходит. `typeof fn === 'function'`, но `await fn('world')` отклоняется:

```text
ForeignThrowError: internal error in `?`:
Cannot read properties of undefined (reading 'prefix')
cause: TypeError: Cannot read properties of undefined (reading 'prefix')
  at Object.<anonymous> (.../repro-arrival-export-configuration.mjs:10:47)
  at .../common/symbols/rosetta.js:577:34
  at applyMembraneClosure (.../run/RunContext.js:24:33)
  ...
  at .../values/primitives/ACallable.js:131:21
```

`this.configuration` отсутствует целиком; это не отсутствие одного ключа `prefix`.
Исходный configuration успешно валидируется и используется в контрольном вызове.

## Куда смотреть — гипотеза, не установленная причина

В текущих исходниках:

- `packages/arrival/src/eval/generator-exec.ts:613`: `exec` делает
  `applyMembraneClosure(state.runCtx, () => toJS(v))` при экспорте.
- `packages/arrival/src/values/primitives/ACallable.ts:169`: `hostProjectionOf`.
- Там выбирается `exit?.scope ?? currentRegionScope() ?? detachedScope()`.
- Полученный wrapper использует `scope.runCtx` для аргументов и `makeCallCtx`.
- `packages/arrival/src/run/CallCtx.ts` получает configuration по owning capability
  из таблицы `runCtx.capabilityConfigurations`.

Гипотеза: при верхнеуровневом экспорте не сохраняется region исходного run; fallback
выбирает detached scope без таблицы configuration. Наличие `applyMembraneClosure`
само по себе, по наблюдаемому поведению, не гарантирует сохранение такого scope.
Это стоит проверить трассировкой, не исправлять глобальным хранением configuration.

## Связанный эксперимент и обход в потребителе

Передача lambda аргументом `symbol.rosetta` через `s.procedure()` сохраняет живой
контекст **внутри вызова символа**. Сохранение callback и вызов после возврата символа
даёт `RegionEscapeError` — это отдельное, явно диагностированное ограничение lifetime,
не тот же TypeError и не требование отключить защиту region.

Его репродукция: `packages-pipeline/workflows/scripts/probe-lambda.mjs`.

Временный обход: `withWorkflow` в `packages-common/workflow-runtime/src/harness.ts` принимает
Scheme callable через `workflow/use` и выполняет весь JS consumer внутри открытого
вызова символа. Consumer вызывает `await fn(input)` последовательно и завершается
до закрытия region. Не меняли код Arrival и не подменяли configuration глобальной
переменной. Обход неудобен для желаемого API свободно экспортируемого workflow.

## Проверки для исправления

1. Приведённая репродукция: контроль и экспорт возвращают одинаковое значение.
2. Две лямбды из разных exec с prefix A/B сохраняют собственную configuration,
   в том числе при чередующихся вызовах.
3. Повторный вызов одной экспортированной лямбды с разными JS-аргументами.
4. Async capability: configuration сохраняется и после await внутри реализации.
5. Кэш/replay и resources остаются привязаны к правильному run; отсутствие утечек
   стоит проверить отдельно, эта репродукция их потерю не доказывает.
6. Region-bound callback по-прежнему не может незаконно пережить свой вызов.
7. Определить lifetime/disposal экспортированного workflow и поведение после dispose.

Критерий приёмки потребителя: возможность использовать одну скомпилированную
Scheme-программу как `const parse = ...; await parse(input)` с настроенными
EnvCapability, без удержания искусственного `workflow/use` на весь eval-прогон.

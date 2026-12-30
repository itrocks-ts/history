[![npm version](https://img.shields.io/npm/v/@itrocks/history?logo=npm)](https://www.npmjs.org/package/@itrocks/history)
[![npm downloads](https://img.shields.io/npm/dm/@itrocks/history)](https://www.npmjs.org/package/@itrocks/history)
[![GitHub](https://img.shields.io/github/last-commit/itrocks-ts/history?color=2dba4e&label=commit&logo=github)](https://github.com/itrocks-ts/history)
[![issues](https://img.shields.io/github/issues/itrocks-ts/history)](https://github.com/itrocks-ts/history/issues)
[![discord](https://img.shields.io/discord/1314141024020467782?color=7289da&label=discord&logoColor=white)](https://25.re/ditr)

# history

Records saved object changes and displays their previous and new values.

*This documentation was written by an artificial intelligence and may contain errors or approximations.
It has not yet been fully reviewed by a human. If anything seems unclear or incomplete,
please feel free to contact the author of this package.*

## Installation

```sh
npm i @itrocks/history
```

## Record changes

Define a subclass of `HistoryEntry` and apply `HistoryOf(referenceProperty)` to initialise its display, list,
representative, sort and storage metadata. Apply `@History(EntryType)` to the class being tracked to record updates.
The optional second argument is an array of property names to ignore. TypeScript checks the names against the
tracked class. These properties are still saved. Omitting the array or passing `[]` adds no exclusions.

```ts
import { History }       from '@itrocks/history'
import { Markdown }      from '@itrocks/markdown'
import type { Binary }   from '@itrocks/property-type'
import { TicketHistory } from './ticket-history'

@History(TicketHistory, ['created', 'descriptionBlob', 'modified'])
export class Ticket
{

	created = new Date()

	@Markdown(true, false, 'descriptionBlob')
	description = ''

	descriptionBlob?: Binary

	modified?: Date

}
```

File `ticket-history.ts`:

```ts
import { HistoryEntry } from '@itrocks/history'
import { HistoryOf }    from '@itrocks/history'
import type { Ticket }  from './ticket'

@HistoryOf('ticket')
export class TicketHistory extends HistoryEntry
{

	constructor(public ticket: Ticket)
	{
		super()
	}

}
```

The base class declares the shared actions and value transformers. `HistoryOf()` creates a separate store
for each concrete class. The list shows the date, user and reference. The default order puts the newest entries
first, then sorts by user and reference for equal dates.
See [descending order](https://github.com/itrocks-ts/sort#descending-order) for the `-date` syntax.
The reference property name is checked by TypeScript. No constructor parameter reflection or runtime import of
the tracked class is required to configure the entry.

Creating an object leaves its history empty. Each subsequent save creates one entry if a recorded property changes.
The first change to a recorded property stores its initial value as `before`. Saving unchanged data or changing
only ignored properties creates no entry. Properties declared as `Binary` are always ignored.
In the example, editing `description` and `modified` together records only `description`.
Each entry contains `date` (Unix milliseconds), `user` and `changes`.
Each `Change` stores the property name, the original object identifier (`targetId`) and its JSON-encoded `before`
value in the `history` table. Object references contain only their identifiers; collections contain identifier arrays.
Absent values and empty invalid dates encode as null.
Dates encode as ISO strings. Getters and properties marked `SkipWrite` are excluded.

The adapter must provide the storage API plus `transaction(task)` and `withTableLock(type, task)`.
The around-save event serialises writes and saves the target and history atomically.
An error writing history rolls back the target write. Other handlers running before the around-save event retain
their own transaction boundaries.
The decorators register storage events on the target class; subclasses inherit them through storage-event.
Generic comparison belongs to `AfterChange` in [storage-event](https://github.com/itrocks-ts/storage-event).
History skips events where `created` is true. For updates, it stores the previous values of recorded properties
from the event.

## Display changes

History HTML output shows scalar values using the original property's output transformer. References display their
current readable labels. A deleted reference displays its identifier with a # prefix. Labels are resolved at display
time; renaming an object changes the label displayed in old entries.
The declaring class's relative module path and export name are stored on each change. Keep those resolvable when
moving or renaming model modules.

Properties marked `Multiline()` are displayed as a diff across the two value columns automatically.
The formatter reads `multilineOf()` from [string-formats](https://github.com/itrocks-ts/string-formats).
[Markdown](https://github.com/itrocks-ts/markdown) declares this metadata implicitly; no extra annotation is needed.
It uses [diff](https://github.com/kpdecker/jsdiff) with one context line around each changed region.
Context is blue, additions green and deletions red, with explicit + and - markers.
Separate excerpts have a (...) line between them; line numbers and technical hunk headers are omitted.
Raw text is escaped through the shared form-controls formatter before rendering.
The previous values remain stored. HTML templates and CSS belong to this package.

`Change.after` is an asynchronous getter marked `Store(false)`. It returns the next change's `before` value for the
same property, module, class and object identifier. Changes are ordered by their increasing storage identifier.
If there is no later change for that field, it serialises the current value on the original object.
The getter returns a promise containing the same JSON encoding as `before`; it does not cache or store the result.
If the original object has been deleted, earlier values remain reconstructible through subsequent changes.
The latest value is unavailable and renders as such instead of presenting it as an empty value.

## Use with it.rocks

Installing the package activates storage events and composes the standard HTML and JSON save actions to supply
`request.request.session.user` through an asynchronous context. Concurrent requests have separate user contexts.
Register the domain history route and requested menu entry in the application configuration. Standard history actions
are read-only: list, output, summary and JSON. Do not expose write actions for history subclasses.

## Use outside it.rocks

Activate storage-event on the adapter and enable class-file registration before loading domain modules.
Wrap programmatic writes with `withHistoryUser(user, () => source.save(object))` to identify their author.
Writes outside this context have no user. This callback returns its result unchanged and supports asynchronous work.
Provide the usual transformer, class-view and template integration for HTML output.

## Verification

`npm test` builds the package and tests creation, updates, references, exclusions, user isolation, rollback, timestamps,
empty dates, HTML escaping, limited diff context and reconstruction across successive saves using an in-memory adapter.

## Source organisation

`model.ts` owns the history entities and value reconstruction; `record.ts` installs storage hooks; `user.ts` supplies
the request author context; `transformers.ts` owns presentation and transformer registration. `history.ts` exposes
the public API. HTML templates are copied from `src/` to `cjs/`. The Sass compiler builds
`src/history.scss` into `css/history.css` without a source map.

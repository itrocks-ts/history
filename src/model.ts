import { Actions }                from '@itrocks/action'
import { CLEAR }                  from '@itrocks/action'
import { appDir }                 from '@itrocks/app-dir'
import type { Type }              from '@itrocks/class-type'
import { Representative }         from '@itrocks/class-view'
import { MaxLength }              from '@itrocks/length'
import { List }                   from '@itrocks/list-properties'
import { Binary }                 from '@itrocks/property-type'
import { DisplayOrder }           from '@itrocks/property-view'
import { Invisible }              from '@itrocks/property-view'
import { greater }                from '@itrocks/sql-functions'
import { dataSource }             from '@itrocks/storage'
import { Limit }                  from '@itrocks/storage'
import { Sort }                   from '@itrocks/storage'
import { Store }                  from '@itrocks/store'
import { HTML }                   from '@itrocks/transformer'
import { OUTPUT }                 from '@itrocks/transformer'
import { Transform }              from '@itrocks/transformer'
import { User }                   from '@itrocks/user'
import { resolve }                from 'node:path'
import { changesOutput }          from './transformers'
import { fieldOutput }            from './transformers'
import { initChangeTransformers } from './transformers'
import { valueOutput }            from './transformers'

async function afterValue(change: Change): Promise<string | undefined>
{
	const source = dataSource()
	if (!source.isObjectConnected(change)) return

	// Read current data first so a concurrent save cannot skip its new before value.
	const object  = await source.searchOne(targetType(change), { id: change.targetId })
	const current = object
		? serialise(await object[change.property])
		: undefined
	const next = await source.searchOne(Change, {
		id:           greater(change.id),
		property:     change.property,
		targetClass:  change.targetClass,
		targetId:     change.targetId,
		targetModule: change.targetModule
	}, [new Sort(['id']), new Limit(1)])

	return next
		? next.before
		: current
}

export function serialise(value: unknown): string
{
	if (Array.isArray(value)) {
		return JSON.stringify(value.map(item => (
			(item && (typeof item === 'object') && !(item instanceof Date))
				? item.id
				: item
		)))
	}
	if (value instanceof Date) {
		return Number.isNaN(value.getTime())
			? 'null'
			: JSON.stringify(value.toISOString())
	}
	if (value && (typeof value === 'object')) {
		if (!('id' in value)) {
			throw new TypeError('History requires a saved reference')
		}
		return JSON.stringify(value.id)
	}
	return JSON.stringify(value ?? null)
}

export function targetType(change: Change): Type<Record<string, any>>
{
	return require(resolve(appDir, change.targetModule))[change.targetClass]
}

@Actions(CLEAR, 'json', 'list', 'output', 'summary')
@DisplayOrder('property', 'before', 'after')
@List('property', 'before', 'after')
@Representative('property')
@Store('history')
export class Change
{

	@Store(false)
	get after(): Promise<Binary | undefined>
	{
		return afterValue(this)
	}

	@MaxLength(16_777_215)
	@Transform(HTML, OUTPUT, valueOutput)
	before: Binary = 'null'

	@Transform(HTML, OUTPUT, fieldOutput)
	property = ''

	@Invisible()
	targetClass = ''

	@Invisible()
	targetId = ''

	@Invisible()
	targetModule = ''

}

@Actions(CLEAR, 'json', 'list', 'output', 'summary')
@DisplayOrder('date', 'user', 'changes')
export class HistoryEntry
{

	@Transform(HTML, OUTPUT, changesOutput)
	changes: Change[] = []

	@Transform(HTML, OUTPUT, (value: number) => new Date(Number(value)).toLocaleString())
	date = Date.now()

	user?: User

}

initChangeTransformers(Change)

import { appDir }                  from '@itrocks/app-dir'
import { fileOf }                  from '@itrocks/class-file'
import { baseType }                from '@itrocks/class-type'
import type { ObjectOrType }       from '@itrocks/class-type'
import type { Type }               from '@itrocks/class-type'
import { typeOf }                  from '@itrocks/class-type'
import { Representative }          from '@itrocks/class-view'
import { List }                    from '@itrocks/list-properties'
import { Binary }                  from '@itrocks/property-type'
import { DisplayOrder }            from '@itrocks/property-view'
import { ReflectProperty }         from '@itrocks/reflect'
import { Sort }                    from '@itrocks/sort'
import { DataSource }              from '@itrocks/storage'
import { AfterChange }             from '@itrocks/storage-event'
import type { AfterChangeContext } from '@itrocks/storage-event'
import { AroundSave }              from '@itrocks/storage-event'
import type { AroundSaveContext }  from '@itrocks/storage-event'
import { BeforeSave }              from '@itrocks/storage-event'
import { Store }                   from '@itrocks/store'
import { relative }                from 'node:path'
import { sep }                     from 'node:path'
import { Change }                  from './model'
import { HistoryEntry }            from './model'
import { serialise }               from './model'
import { historyUser }             from './user'

interface TransactionalSource extends DataSource
{
	transaction<T>(task: () => Promise<T>): Promise<T>
	withTableLock<T>(type: ObjectOrType, task: () => Promise<T>): Promise<T>
}

export function History<T extends object>(entryType: new (object: T) => HistoryEntry)
{
	return (target: new (...args: any[]) => T) =>
	{
		BeforeSave(async (object: T, { source }) =>
		{
			const preview = new entryType(object)
			await source.search(typeOf(preview), { id: -1 })
			await source.search(Change, { id: -1 })
			await source.readCollectionIds(source.connectObject(preview, -1), 'changes', Change)
		})(target)
		AroundSave((object: T, { save, source }: AroundSaveContext<TransactionalSource, T>) =>
			source.withTableLock(typeOf(object), () => source.transaction(save))
		)(target)
		AfterChange(async (object: T, { changes, source }: AfterChangeContext) =>
		{
			const selected = changes.filter(change =>
				new ReflectProperty(object, change.property as keyof T).type?.lead !== Binary
			)
			if (!selected.length) return
			const type  = baseType(typeOf(object))
			const entry = new entryType(object)

			entry.user    = historyUser()
			entry.changes = selected.map(({ before, property }) =>
			{
				const change = new Change()

				change.before       = serialise(before)
				change.property     = String(property)
				change.targetClass  = type.name
				change.targetId     = String((object as T & { id: number | string }).id)
				change.targetModule = relative(appDir, fileOf(type)).split(sep).join('/')

				return change
			})

			await source.save(entry)
		})(target)
	}
}

export function HistoryOf<P extends string>(property: P)
{
	return <T extends HistoryEntry & Record<P, unknown>>(target: Type<T>) =>
	{
		DisplayOrder<T>(property, 'date', 'user', 'changes')(target)
		List<T>(property, 'date', 'user')(target)
		Representative<T>(property, 'date', 'user')(target)
		Sort('date', property)(target)
		Store()(target)
	}
}

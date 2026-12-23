const { HasStorageEvents } = require('@itrocks/storage-event')
const { HistoryEntry }     = require('../cjs/history')

function clone(value)
{
	if (value instanceof Date) {
		return new Date(value)
	}
	if (Array.isArray(value)) {
		return value.map(clone)
	}
	if (!value || (typeof value !== 'object')) return value
	return Object.assign(
		Object.create(Object.getPrototypeOf(value)),
		Object.fromEntries(Object.entries(value).map(([key, item]) => [key, clone(item)]))
	)
}

class MemorySource extends HasStorageEvents
{

	entries = []

	failHistory = false

	nextId = 1

	stored = new Map()

	async persist(object)
	{
		if (object instanceof HistoryEntry) {
			if (this.failHistory) {
				throw new Error('history failed')
			}
			for (const change of object.changes) {
				await this.save(change)
			}
		}
		this.connectObject(object, object.id ?? this.nextId ++)
		const type = object.constructor
		if (!this.stored.has(type)) {
			this.stored.set(type, new Map())
		}
		this.stored.get(type).set(object.id, clone(object))
		if (object instanceof HistoryEntry) {
			this.entries.push(clone(object))
		}
		return object
	}

	async read(type, id)
	{
		return (await this.search(
			type,
			(id === undefined) ? {} : { id }
		))[0]
	}

	async readCollectionIds()
	{
		return []
	}

	async remove(type, id)
	{
		this.stored.get((typeof type === 'function')
			? type
			: type.constructor)?.delete(id)
	}

	async search(type, criteria = {}, options = [])
	{
		let rows = [...this.stored.entries()]
			.filter(([candidate]) => (candidate === type) || (candidate.prototype instanceof type))
			.flatMap(([, records]) => [...records.values()])
			.filter(row => Object.entries(criteria).every(([key, value]) => (
				(value?.name === 'greater')
					? (row[key] > value.value)
					: (String(row[key]) === String(value))
			)))
			.sort((a, b) => a.id - b.id)
		for (
			const option of Array.isArray(options)
				? options
				: [options]
		) {
			if (option.limit) {
				rows = rows.slice(0, option.limit)
			}
		}
		return rows.map(clone)
	}

	async transaction(task)
	{
		const count  = this.entries.length
		const stored = new Map([...this.stored].map(([type, records]) => [type, new Map(records)]))

		try {
			return await task()
		}
		catch (error) {
			this.stored         = stored
			this.entries.length = count
			throw error
		}
	}

	withTableLock(_type, task)
	{
		return task()
	}

}

module.exports = { MemorySource }

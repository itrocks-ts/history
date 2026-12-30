require('@itrocks/class-file/automation')

const { actionsOf }        = require('@itrocks/action')
const { representativeOf } = require('@itrocks/class-view')
const { listOf }           = require('@itrocks/list-properties')
const { displayOrderOf }   = require('@itrocks/property-view')
const { reverse }          = require('@itrocks/sort')
const { sortOf }           = require('@itrocks/sort')
const { storeOf }          = require('@itrocks/store')
const { createDataSource } = require('@itrocks/storage')
const { applyTransformer } = require('@itrocks/transformer')
const { HTML }             = require('@itrocks/transformer')
const { OUTPUT }           = require('@itrocks/transformer')
const assert               = require('node:assert/strict')
const { execFileSync }     = require('node:child_process')
const { dirname }          = require('node:path')
const { join }             = require('node:path')
const { test }             = require('node:test')
const { HistoryEntry }     = require('../cjs/history')
const { withHistoryUser }  = require('../cjs/history')
const { changesOutput }    = require('../cjs/transformers')
const { diffOutput }       = require('../cjs/transformers')

const compilerManifest = require.resolve('typescript/package.json')
const compiler         = join(dirname(compilerManifest), require(compilerManifest).bin.tsc)

execFileSync(process.execPath, [compiler, '-p', __dirname + '/tsconfig.json'])

// Fixtures load after compilation so class-file can register their runtime declarations.
const { Document }        = require('./.compiled/fixtures')
const { DocumentHistory } = require('./.compiled/fixtures')
const { Draft }           = require('./.compiled/fixtures')
const { OtherDocument }   = require('./.compiled/fixtures')
const { OtherHistory }    = require('./.compiled/fixtures')

function createSource()
{
	return createDataSource({ engine: require.resolve('./memory-source.cjs') })
}

test('configures each history reference without leaking metadata to sibling classes', () =>
{
	for (const [type, reference] of [[DocumentHistory, 'document'], [OtherHistory, 'subject']]) {
		assert.deepEqual(actionsOf(type), ['json', 'list', 'output', 'summary'])
		assert.deepEqual(displayOrderOf(type), [reference, 'date', 'user', 'changes'])
		assert.deepEqual(listOf(type), ['date', 'user', reference])
		assert.deepEqual(representativeOf(type), ['date', 'user', reference])
		assert.deepEqual(sortOf(type), [reverse('date'), 'user', reference])
		assert.equal(storeOf(type), type.name)
	}
	assert.equal(storeOf(HistoryEntry), false)
	assert.deepEqual(displayOrderOf(HistoryEntry), ['date', 'user', 'changes'])
})

test('creates a new object without history entries or preliminary reads', async t =>
{
	const source      = createSource()
	const search      = t.mock.method(source, 'search')
	const collections = t.mock.method(source, 'readCollectionIds')

	await source.save(Object.assign(new Document(), { subject: 'Initial' }))

	assert.equal(source.entries.length, 0)
	assert.equal(search.mock.callCount(), 0)
	assert.equal(collections.mock.callCount(), 0)
})

test('creates entries only for changed recorded fields', async () =>
{
	const object = Object.assign(new Document(), { subject: 'Initial' })
	const source = createSource()

	await source.save(object)
	object.subject = 'Updated'

	await source.save(object)
	assert.equal(source.entries.length, 1)
	const changes = source.entries[0].changes
	assert.deepEqual(changes.map(change => change.property), ['subject'])
	assert.equal(changes[0].before, '"Initial"')
	assert.equal(await changes[0].after, '"Updated"')
	object.blob     = 'technical'
	object.treePath = 'derived'

	await source.save(object)
	assert.equal(source.entries.length, 1)
})

test('ignores creation with a predefined identifier and records the first reference assignment', async () =>
{
	const object = Object.assign(new Document(), { subject: 'Initial' })
	const source = createSource()

	source.connectObject(object, 42)
	await source.save(object)
	assert.equal(source.entries.length, 0)
	object.priority = { id: 7 }

	await source.save(object)
	assert.equal(source.entries.length, 1)
	const change = source.entries[0].changes[0]
	assert.equal(change.property, 'priority')
	assert.equal(change.before, 'null')
	assert.equal(await change.after, '7')
})

test('ignores selected properties only on the configured class', async () =>
{
	const source = createSource()
	const draft  = await source.save(new Draft())

	draft.date = new Date(0)
	draft.revision ++
	await source.save(draft)
	assert.equal(source.entries.length, 0)
	assert.equal((await source.read(Draft, draft.id)).revision, 1)

	draft.revision ++
	draft.subject = 'Updated'
	await source.save(draft)
	assert.deepEqual(source.entries[0].changes.map(change => change.property), ['subject'])

	const document = await source.save(new Document())
	document.date = draft.date
	await source.save(document)
	assert.deepEqual(source.entries[1].changes.map(change => change.property), ['date'])
})

test('keeps historical values when the object is deleted and marks the last value unavailable', async () =>
{
	const source = createSource()
	const object = await source.save(new Document())

	object.subject = 'First'
	await source.save(object)
	object.subject = 'Second'

	await source.save(object)
	await source.deleteId(Document, object.id)
	assert.equal(await source.entries[0].changes[0].after, '"First"')
	const last = source.entries[1].changes[0]
	assert.equal(await last.after, undefined)
	const html = String(await changesOutput([last]))
	assert.ok(html.includes('Unavailable'))
	assert.ok(!html.includes('history-diff'))
})

test('keeps object and class identities separate when finding the next change', async () =>
{
	const source = createSource()
	const first  = await source.save(new Document())

	first.subject = 'One'
	await source.save(first)
	const other = Object.assign(new Document(), { subject: 'Other' })
	await source.save(other)
	other.subject = 'Other updated'
	await source.save(other)
	const otherType = Object.assign(new OtherDocument(), { subject: 'Different type' })
	source.connectObject(otherType, first.id)
	await source.save(otherType)
	otherType.subject = 'Different type updated'
	await source.save(otherType)
	const change = source.entries[0].changes.find(change => change.property === 'subject')
	assert.equal(await change.after, '"One"')
})

test('loads the runtime class so lazy references retain their previous values', async () =>
{
	const BuiltClass = (() => class extends Document
	{})()
	const object = Object.assign(new BuiltClass(), {
		assigned: [{ id: 2 }],
		priority: { id: 7 },
		subject:  'Initial'
	})
	const source = createSource()

	await source.save(object)
	await source.save(object)
	assert.equal(source.entries.length, 0)
	object.assigned = [{ id: 4 }]
	object.priority = { id: 9 }

	await source.save(object)
	const changes = Object.fromEntries(source.entries[0].changes.map(change => [change.property, change]))
	assert.equal(changes.priority.before, '7')
	assert.equal(await changes.priority.after, '9')
	assert.equal(changes.assigned.before, '[2]')
	assert.equal(await changes.assigned.after, '[4]')
})

test('marks omitted lines only between separate change excerpts', async () =>
{
	const before = Array.from({ length: 30 }, (_, index) => 'line ' + index)
	const after  = [...before]
	after[4]  = 'first change'
	after[24] = 'distant change'

	const html = String(await diffOutput(before.join('\n'), after.join('\n')))
	assert.equal((html.match(/history-diff-gap/g) ?? []).length, 1)
	assert.ok(html.includes('(...)'))
	assert.ok(!html.includes('line 12'))
	assert.ok(!html.includes('@@'))
	const single = String(await diffOutput('before', 'after'))
	assert.ok(!single.includes('history-diff-gap'))
})

test('reconstructs each after value from the next same-field change or current object', async () =>
{
	const source = createSource()
	const object = await source.save(new Document())

	object.subject = 'First'
	await source.save(object)
	object.priority = { id: 7 }

	await source.save(object)
	object.subject = 'Second'

	await source.save(object)
	object.subject = 'Third'

	await source.save(object)

	const first  = source.entries[0].changes.find(change => change.property === 'subject')
	const last   = source.entries[3].changes.find(change => change.property === 'subject')
	const second = source.entries[2].changes.find(change => change.property === 'subject')

	assert.equal(await first.after, '"First"')
	assert.equal(await second.after, '"Second"')
	assert.equal(await last.after, '"Third"')
	assert.equal(Object.hasOwn(first, 'after'), false)
	assert.equal(Object.hasOwn(last, 'after'), false)
	assert.equal(first.targetId, String(object.id))
})

test('reconstructs earlier reference IDs and lists after later saves', async () =>
{
	const source = createSource()
	const object = await source.save(new Document())

	object.assigned = [{ id: 2 }]
	object.priority = { id: 7 }
	await source.save(object)
	object.assigned = [{ id: 3 }, { id: 4 }]
	object.priority = { id: 9 }

	await source.save(object)
	object.assigned = []
	object.priority = undefined

	await source.save(object)
	const first  = Object.fromEntries(source.entries[0].changes.map(change => [change.property, change]))
	const middle = Object.fromEntries(source.entries[1].changes.map(change => [change.property, change]))
	assert.equal(await first.priority.after, '7')
	assert.equal(await first.assigned.after, '[2]')
	assert.equal(await middle.priority.after, '9')
	assert.equal(await middle.assigned.after, '[3,4]')
})

test('records the user in its async context and preserves timestamp precision', async () =>
{
	const sources = [createSource(), createSource()]

	await Promise.all(sources.map((source, index) => withHistoryUser({ id: index + 10 }, async () =>
	{
		const object = await source.save(new Document())

		object.subject = `Author ${index}`

		await source.save(object)
	})))
	assert.equal(sources[0].entries[0].user.id, 10)
	assert.equal(sources[1].entries[0].user.id, 11)
	assert.ok(Math.abs(sources[0].entries[0].date - Date.now()) < 5000)

	const object = await sources[0].read(Document)

	object.subject = 'Without author'

	await sources[0].save(object)
	assert.equal(sources[0].entries[1].user, undefined)
})

test('renders a text change once across both value columns', async () =>
{
	const object = Object.assign(new Document(), { subject: 'Before' })
	const source = createSource()

	await source.save(object)
	object.subject = 'After'

	await source.save(object)
	const html = String(await changesOutput(source.entries[0].changes))
	assert.ok(html.includes('colspan="2"'))
	assert.ok(html.includes('-Before'))
	assert.ok(html.includes('+After'))
})

test('rolls back the object if history cannot be saved', async () =>
{
	const object = Object.assign(new Document(), { subject: 'Before' })
	const source = createSource()

	await source.save(object)
	object.subject     = 'After'
	source.failHistory = true

	await assert.rejects(source.save(object), /history failed/)
	assert.equal((await source.read(Document)).subject, 'Before')
	assert.equal(source.entries.length, 0)
})

test('shows limited context and safe coloured additions and removals', async () =>
{
	const before = Array.from({ length: 30 }, (_, index) => 'line ' + index)
	const after  = [...before]
	after[15] = '<script>new content</script>'

	const html = String(await diffOutput(before.join('\n'), after.join('\n')))
	assert.ok(html.includes('line 14'))
	assert.ok(html.includes('line 16'))
	assert.ok(!html.includes('line 12'))
	assert.ok(!html.includes('line 18'))
	assert.ok(html.includes('class="removed"'))
	assert.ok(html.includes('class="added"'))
	assert.ok(html.includes('class="context"'))
	assert.ok(!html.includes('@@'))
	assert.ok(!html.includes('<h4>'))
	assert.ok(html.includes('&lt;script&gt;'))
	assert.ok(!html.includes('<script>'))
	assert.equal(String(await diffOutput('same', 'same')).includes('<section>'), false)
})

test('stores old and new values and reference IDs', async () =>
{
	const object = Object.assign(new Document(), {
		assigned: [{ id: 2, name: 'Two' }],
		priority: { id: 7 },
		subject:  'Before'
	})
	const source = createSource()

	await source.save(object)
	object.assigned = [{ id: 3, name: 'Three' }, { id: 4, name: 'Four' }]
	object.priority = undefined
	object.subject  = 'After'

	await source.save(object)
	const changes = Object.fromEntries(source.entries[0].changes.map(change => [change.property, change]))
	assert.equal(changes.subject.before, '"Before"')
	assert.equal(await changes.subject.after, '"After"')
	assert.equal(changes.assigned.before, '[2]')
	assert.equal(await changes.assigned.after, '[3,4]')
	assert.equal(changes.priority.before, '7')
	assert.equal(await changes.priority.after, 'null')
})

test('treats empty optional dates as absent and escapes plain text', async () =>
{
	const source = createSource()
	const object = await source.save(new Document())

	object.date    = new Date('')
	object.subject = '<script>bad</script>'
	await source.save(object)
	assert.ok(!source.entries[0].changes.some(change => change.property === 'date'))
	const change = source.entries[0].changes.find(change => change.property === 'subject')
	assert.equal(
		await applyTransformer(await change.after, change, 'after', HTML, OUTPUT),
		'&lt;script&gt;bad&lt;/script&gt;'
	)
	const entry = new HistoryEntry()
	assert.ok(await applyTransformer(BigInt(entry.date), entry, 'date', HTML, OUTPUT))
})

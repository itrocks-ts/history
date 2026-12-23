import type { ObjectOrType }      from '@itrocks/class-type'
import type { Type }              from '@itrocks/class-type'
import { representativeValueOf }  from '@itrocks/class-view'
import { escapeHtml }             from '@itrocks/form-controls'
import { displayOf }              from '@itrocks/property-view'
import { ReflectProperty }        from '@itrocks/reflect'
import { dataSource }             from '@itrocks/storage'
import { multilineOf }            from '@itrocks/string-formats'
import { HtmlResponse }           from '@itrocks/template'
import { Template }               from '@itrocks/template'
import { applyTransformer }       from '@itrocks/transformer'
import { HTML }                   from '@itrocks/transformer'
import { OUTPUT }                 from '@itrocks/transformer'
import { resolveTransformer }     from '@itrocks/transformer'
import { setPropertyTransformer } from '@itrocks/transformer'
import { tr }                     from '@itrocks/translate'
import { structuredPatch }        from 'diff'
import type { Change }            from './model'
import { targetType }             from './model'

export async function changesOutput(changes: Change[])
{
	const rows = await Promise.all(changes.map(async change =>
	{
		const after    = await change.after
		const showDiff = (after !== undefined) && multilineOf(targetType(change), change.property)

		return {
			diff: !showDiff
				? []
				: [
					{ markup: await diffOutput(JSON.parse(change.before) ?? '', JSON.parse(after ?? 'null') ?? '') }
				],
			label: fieldOutput(change.property, change),
			values: !showDiff
				? [
					{
						after:  await applyTransformer(after, change, 'after', HTML, OUTPUT),
						before: await applyTransformer(change.before, change, 'before', HTML, OUTPUT)
					}
				]
				: []
		}
	}))

	return new HtmlResponse(
		await new Template({ rows }).parseFile(__dirname + '/changes.html'),
		'<link rel="stylesheet" href="/@itrocks/history/css/history.css">'
	)
}

export async function diffOutput(before: string, after: string, context = 1)
{
	const patch = structuredPatch('', '', before, after, '', '', { context, stripTrailingCr: true })
	const hunks = patch.hunks.map((hunk, index) => ({
		lines:     hunk.lines.filter(line => [' ', '+', '-'].includes(line[0])).map(line => ({
			kind:
				(line[0] === '+') ? 'added'   :
				(line[0] === '-') ? 'removed' :
				'context',
			text: escapeHtml(line)
		})),
		separator: index > 0
	}))

	return new HtmlResponse(
		await new Template({ hunks }).parseFile(__dirname + '/diff.html'),
		'<link rel="stylesheet" href="/@itrocks/history/css/history.css">'
	)
}

export function fieldOutput(value: string, change: ObjectOrType<Change>)
{
	return escapeHtml(tr(displayOf(targetType(change as Change), value)))
}

export function initChangeTransformers(type: Type<Change>)
{
	setPropertyTransformer(type, 'after', HTML, OUTPUT, valueOutput)
}

export async function valueOutput(value: string | undefined, target: ObjectOrType<Change>)
{
	if (value === undefined) {
		return escapeHtml(tr('Unavailable'))
	}
	const change   = target as Change
	const type     = targetType(change)
	const property = new ReflectProperty(type, change.property)
	let   decoded  = JSON.parse(value)
	if (decoded === null) return ''
	if (property.relation?.target) {
		const target = property.relation.target
		if (Array.isArray(decoded)) {
			const objects = await dataSource().readMultiple(target, decoded)
			return (await Promise.all(decoded.map(async (id: number | string) =>
			{
				const object = objects.find(object => String(object.id) === String(id))
				return object
					? escapeHtml(await representativeValueOf(object))
					: ('#' + id)
			}))).join(', ')
		}
		else {
			const object = await dataSource().searchOne(target, { id: decoded })
			return object
				? escapeHtml(await representativeValueOf(object))
				: ('#' + decoded)
		}
	}
	else if (property.type.lead === Date) {
		decoded = new Date(decoded)
	}
	const object = Object.create(type.prototype)

	object[change.property] = decoded

	return resolveTransformer(object, change.property, HTML, OUTPUT)
		? applyTransformer(decoded, object, change.property, HTML, OUTPUT)
		: escapeHtml(decoded)
}

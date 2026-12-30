import { History }      from '@itrocks/history'
import { HistoryEntry } from '@itrocks/history'
import { HistoryOf }    from '@itrocks/history'
import type { Binary }  from '@itrocks/property-type'
import { Multiline }    from '@itrocks/string-formats'

export class Reference
{

	id = 0

	name = ''

}

@HistoryOf('document')
export class DocumentHistory extends HistoryEntry
{

	constructor(public document: object)
	{
		super()
	}

}

@History(DocumentHistory)
export class Document
{

	assigned: Reference[] = []

	blob: Binary = ''

	date?: Date

	priority?: Reference

	@Multiline()
	subject = ''

	treePath: Binary = ''

}

@History<Draft>(DocumentHistory, ['date', 'revision'])
export class Draft
{

	date?: Date

	revision = 0

	subject = ''

}

export class OtherDocument extends Document
{}

@HistoryOf('subject')
export class OtherHistory extends HistoryEntry
{

	constructor(public label: string, public subject: Document)
	{
		super()
	}

}

import { Request }           from '@itrocks/action-request'
import { Save }              from '@itrocks/save'
import { User }              from '@itrocks/user'
import { AsyncLocalStorage } from 'node:async_hooks'

const users = new AsyncLocalStorage<User | undefined>()

export function historyUser()
{
	return users.getStore()
}

export function withHistoryUser<T>(user: User | undefined, task: () => T): T
{
	return users.run(user, task)
}

export class SaveWithHistoryUser<T extends object = object> extends Save<T>
{

	override html(request: Request<T>, object?: T)
	{
		return withHistoryUser(request.request.session.user, () => super.html(request, object))
	}

	override json(request: Request<T>, object?: T)
	{
		return withHistoryUser(request.request.session.user, () => super.json(request, object))
	}

}

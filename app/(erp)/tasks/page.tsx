import { requirePagePermission } from '@/modules/permissions/page-access';
import { TASK_PERMISSIONS } from '@/modules/tasks/policy';
import TaskWorkspace from './task-workspace';
export default async function TaskPage(){await requirePagePermission(TASK_PERMISSIONS.view);return <TaskWorkspace/>;}

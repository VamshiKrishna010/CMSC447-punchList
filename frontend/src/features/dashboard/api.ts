import { z } from 'zod';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/apiClient';
import { workTrendsSchema } from './workTrends';

export const projectSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().optional(),
  location: z.string().nullable(),
  is_archived: z.boolean(),
  my_role: z.enum(['admin', 'power_collaborator', 'collaborator']),
  counts: z.object({
    open: z.number().int().nonnegative(),
    in_progress: z.number().int().nonnegative(),
    completed: z.number().int().nonnegative(),
    overdue: z.number().int().nonnegative(),
    total: z.number().int().nonnegative(),
  }),
  thumbnail_url: z.string().nullable(),
  updated_at: z.iso.datetime(),
});
export const assignedSchema = z.object({
  id: z.string(),
  project_id: z.string(),
  project_name: z.string(),
  item_number: z.number().int(),
  title: z.string(),
  status: z.enum(['open', 'in_progress', 'completed']),
  priority: z.enum(['low', 'medium', 'high', 'critical']),
  category: z.enum([
    'architectural',
    'structural',
    'mechanical_hvac',
    'electrical',
    'plumbing',
    'fire_protection',
    'finishes',
    'furniture_equipment',
    'site',
    'other',
  ]),
  location: z.string().nullable(),
  due_date: z.iso.date().nullable(),
  drawing: z.object({ id: z.string(), name: z.string() }),
});
export const useProjects = () =>
  useQuery({
    queryKey: ['projects'],
    queryFn: () => api('/projects', {}, z.array(projectSchema)),
    refetchInterval: 30_000,
  });
export const useAssigned = () =>
  useQuery({
    queryKey: ['assigned'],
    queryFn: () => api('/me/punch-items?status=open,in_progress', {}, z.array(assignedSchema)),
    refetchInterval: 30_000,
  });

export const useWorkTrends = () =>
  useQuery({
    queryKey: ['work-trends', 14],
    queryFn: () => api('/me/work-trends?days=14', {}, workTrendsSchema),
    refetchInterval: 30_000,
  });

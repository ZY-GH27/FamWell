import type { components, operations } from '@/types/api'
import { request } from './client'

export function listFamilies(params?: operations['list_families']['parameters']['query']) {
  return request<components['schemas']['FamilyPageResponse']['data']>({
    url: '/families',
    method: 'GET',
    params,
  })
}

export function createFamily(body: components['schemas']['FamilyCreateRequest']) {
  return request<components['schemas']['FamilyResponse']['data']>({
    url: '/families',
    method: 'POST',
    data: body,
  })
}

export function getFamily(familyId: string) {
  return request<components['schemas']['FamilyResponse']['data']>({
    url: `/families/${encodeURIComponent(familyId)}`,
    method: 'GET',
  })
}

export function getFamilyDashboard(familyId: string) {
  return request<components['schemas']['DashboardResponse']['data']>({
    url: `/families/${encodeURIComponent(familyId)}/dashboard`,
    method: 'GET',
  })
}

export function listMembers(
  familyId: string,
  params?: operations['list_members']['parameters']['query'],
) {
  return request<components['schemas']['MemberPageResponse']['data']>({
    url: `/families/${encodeURIComponent(familyId)}/members`,
    method: 'GET',
    params,
  })
}

export function createMember(
  familyId: string,
  body: components['schemas']['MemberCreateRequest'],
) {
  return request<components['schemas']['MemberResponse']['data']>({
    url: `/families/${encodeURIComponent(familyId)}/members`,
    method: 'POST',
    data: body,
  })
}

export function updateMember(
  familyId: string,
  body: components['schemas']['MemberPatchRequest'],
) {
  return request<components['schemas']['MemberResponse']['data']>({
    url: `/families/${encodeURIComponent(familyId)}/members`,
    method: 'PATCH',
    data: body,
  })
}

export function removeMember(familyId: string, memberId: string) {
  return request<components['schemas']['RemovedMemberResponse']['data']>({
    url: `/families/${encodeURIComponent(familyId)}/members/${encodeURIComponent(memberId)}`,
    method: 'DELETE',
  })
}

export function listFamilyInvitations(
  params?: operations['list_family_invitations']['parameters']['query'],
) {
  return request<components['schemas']['FamilyInvitationPageResponse']['data']>({
    url: '/me/family-invitations',
    method: 'GET',
    params,
  })
}

export function acceptMember(memberId: string) {
  return request<components['schemas']['MemberResponse']['data']>({
    url: `/members/${encodeURIComponent(memberId)}/accept`,
    method: 'POST',
  })
}

export function listGrants(
  memberId: string,
  params?: operations['list_grants']['parameters']['query'],
) {
  return request<components['schemas']['GrantPageResponse']['data']>({
    url: `/members/${encodeURIComponent(memberId)}/grants`,
    method: 'GET',
    params,
  })
}

export function createGrant(
  memberId: string,
  body: components['schemas']['GrantCreateRequest'],
) {
  return request<components['schemas']['GrantResponse']['data']>({
    url: `/members/${encodeURIComponent(memberId)}/grants`,
    method: 'POST',
    data: body,
  })
}

export function revokeGrant(
  memberId: string,
  params: operations['revoke_grant']['parameters']['query'],
) {
  return request<components['schemas']['RevokedGrantResponse']['data']>({
    url: `/members/${encodeURIComponent(memberId)}/grants`,
    method: 'DELETE',
    params,
  })
}

export function getMemberAccess(memberId: string) {
  return request<components['schemas']['MemberAccessResponse']['data']>({
    url: `/members/${encodeURIComponent(memberId)}/access`,
    method: 'GET',
  })
}

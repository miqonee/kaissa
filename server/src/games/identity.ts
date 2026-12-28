// The archive row's unique database key is never a public username.
export function playerIdentity(user: { username: string; isArchived?: boolean }) {
  return user.isArchived
    ? { username: 'Deleted player', isArchived: true }
    : { username: user.username };
}

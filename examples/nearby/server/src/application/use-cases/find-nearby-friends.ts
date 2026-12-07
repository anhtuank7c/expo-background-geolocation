import type { NearbyUser, FriendshipRepository, PresenceStore } from '../../domain/ports';

/**
 * "Who of my friends is near me right now." Candidate set is the friend graph;
 * the proximity test is delegated to the presence store (Redis GEO or PostGIS),
 * so a user is only ever matched against people they are actually friends with.
 */
export class FindNearbyFriends {
  constructor(
    private readonly friendships: FriendshipRepository,
    private readonly presence: PresenceStore,
  ) {}

  async execute(userId: string, radiusMetres: number): Promise<NearbyUser[]> {
    const friendIds = await this.friendships.friendIds(userId);
    if (friendIds.length === 0) return [];
    return this.presence.nearby(userId, friendIds, radiusMetres);
  }
}

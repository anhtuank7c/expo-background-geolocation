import { latLng } from '../../domain/coordinates';
import type { Place } from '../../domain/entities';
import type { IdGenerator, PlaceRepository } from '../../domain/ports';

export interface CreatePlaceInput {
  readonly userId: string;
  readonly name: string;
  readonly latitude: number;
  readonly longitude: number;
  readonly radiusMetres: number;
}

/**
 * Create a place (Home, Work, …). The app registers it as a geofence on the
 * device with `identifier = place.id`, so a crossing arrives in the location
 * batch tagged with that id and the server can name the place in the event.
 */
export class CreatePlace {
  constructor(
    private readonly places: PlaceRepository,
    private readonly ids: IdGenerator,
  ) {}

  async execute(input: CreatePlaceInput): Promise<Place> {
    const place: Place = {
      id: this.ids.next(),
      userId: input.userId,
      name: input.name.trim(),
      center: latLng(input.latitude, input.longitude),
      radiusMetres: input.radiusMetres,
    };
    await this.places.create(place);
    return place;
  }
}

export class ListPlaces {
  constructor(private readonly places: PlaceRepository) {}
  execute(userId: string): Promise<Place[]> {
    return this.places.listByUser(userId);
  }
}

export class DeletePlace {
  constructor(private readonly places: PlaceRepository) {}
  execute(id: string, userId: string): Promise<void> {
    return this.places.delete(id, userId);
  }
}

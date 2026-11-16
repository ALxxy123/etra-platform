import { Injectable, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { livekitEndpoint } from "../../config/livekit-endpoint";
import {
  AccessToken,
  DataPacket_Kind,
  RoomConfiguration,
  type RoomEgress,
  RoomServiceClient,
  TrackSource,
} from "livekit-server-sdk";

export const CLASSROOM_TOKEN_TTL = 60;

/** Server-chosen publish capability. Clients can never widen it. */
export type PublishScope = "none" | "voice" | "presenter";

export type RoomTokenRequest = {
  room: string;
  identity: string;
  name: string;
  scope: PublishScope;
  /** Host grant on top of the scope (speak / share screen). */
  grant?: PublishGrant | null;
  /** Server-set and immutable for the participant (canUpdateOwnMetadata=false). */
  attributes: Record<string, string>;
  maxParticipants: number;
  ttl?: number;
};

const SOURCES: Record<PublishScope, TrackSource[]> = {
  none: [],
  voice: [TrackSource.MICROPHONE, TrackSource.CAMERA],
  presenter: [
    TrackSource.MICROPHONE,
    TrackSource.CAMERA,
    TrackSource.SCREEN_SHARE,
    TrackSource.SCREEN_SHARE_AUDIO,
  ],
};

/** What a host granted on top of a participant's role default. */
export type PublishGrant = { speak: boolean; share: boolean };

/**
 * The publishing sources a participant actually has: their role's scope,
 * widened by any grant. A grant can only add; it never narrows a role.
 */
export function effectiveSources(scope: PublishScope, grant?: PublishGrant | null): TrackSource[] {
  const sources = new Set(SOURCES[scope]);
  if (grant?.speak || grant?.share) {
    sources.add(TrackSource.MICROPHONE);
    sources.add(TrackSource.CAMERA);
  }
  if (grant?.share) {
    sources.add(TrackSource.SCREEN_SHARE);
    sources.add(TrackSource.SCREEN_SHARE_AUDIO);
  }
  return SOURCES.presenter.filter((source) => sources.has(source));
}

function notFound(error: unknown) {
  return (
    (error as { status?: number }).status === 404 ||
    (error as { code?: string }).code === "not_found"
  );
}

@Injectable()
export class LivekitService {
  constructor(private readonly config: ConfigService) {}

  settings() {
    const url = this.config.get<string>("LIVEKIT_URL")?.trim();
    const key = this.config.get<string>("LIVEKIT_API_KEY")?.trim();
    const secret = this.config.get<string>("LIVEKIT_API_SECRET")?.trim();
    if (!url || !key || !secret) {
      throw new ServiceUnavailableException("الفصل المباشر غير مهيأ حالياً");
    }
    try {
      livekitEndpoint(url, this.config.get<string>("NODE_ENV"));
    } catch {
      throw new ServiceUnavailableException("الفصل المباشر غير مهيأ حالياً");
    }
    return { url, key, secret };
  }

  private client() {
    const { url, key, secret } = this.settings();
    return new RoomServiceClient(
      url.replace(/^wss:/, "https:").replace(/^ws:/, "http:"),
      key,
      secret,
      { requestTimeout: 5 },
    );
  }

  /** Publishing sources a scope grants (exposed for tests and reconciliation). */
  static sources(scope: PublishScope) {
    return SOURCES[scope];
  }

  async token(request: RoomTokenRequest) {
    const { url, key, secret } = this.settings();
    const ttl = request.ttl ?? CLASSROOM_TOKEN_TTL;
    const token = new AccessToken(key, secret, {
      identity: request.identity,
      name: request.name,
      ttl,
      attributes: request.attributes,
    });
    token.roomConfig = new RoomConfiguration({
      maxParticipants: request.maxParticipants,
      emptyTimeout: 60,
      departureTimeout: 30,
    });
    const sources = effectiveSources(request.scope, request.grant);
    const canPublish = sources.length > 0;
    token.addGrant({
      roomJoin: true,
      room: request.room,
      canSubscribe: true,
      canPublish,
      // Chat/hand/moderation travel through the authorized API, then the server
      // fans them out. Clients never get a raw data channel to the room.
      canPublishData: false,
      canUpdateOwnMetadata: false,
      hidden: false,
      ...(canPublish ? { canPublishSources: sources } : {}),
    });
    return { token: await token.toJwt(), serverUrl: url, expiresIn: ttl, sources };
  }

  /**
   * Changes a connected participant's publishing live. The SDK fires
   * ParticipantPermissionsChanged on their side, and revoked sources are
   * unpublished by the SFU. Not connected (404) is fine: the next token reads
   * the stored grant.
   */
  async updatePublishing(room: string, identity: string, sources: TrackSource[]) {
    try {
      await this.client().updateParticipant(room, identity, {
        permission: {
          canSubscribe: true,
          canPublish: sources.length > 0,
          canPublishData: false,
          canUpdateMetadata: false,
          hidden: false,
          canPublishSources: sources,
        },
      });
    } catch (error) {
      if (!notFound(error)) throw new ServiceUnavailableException("تعذّر تحديث صلاحيات المشارك");
    }
  }

  async create(room: string, maxParticipants: number, egress?: RoomEgress) {
    try {
      return await this.client().createRoom({
        name: room,
        maxParticipants,
        emptyTimeout: 60,
        departureTimeout: 30,
        ...(egress ? { egress } : {}),
      });
    } catch {
      throw new ServiceUnavailableException("تعذّر الاتصال بخدمة الفصل المباشر");
    }
  }

  async participants(room: string) {
    try {
      return await this.client().listParticipants(room);
    } catch (error) {
      if (notFound(error)) return [];
      throw new ServiceUnavailableException("تعذّر التحقق من المشاركين");
    }
  }

  async rooms() {
    try {
      return await this.client().listRooms();
    } catch {
      throw new ServiceUnavailableException("تعذّر التحقق من خدمة الفصل");
    }
  }

  async close(room: string) {
    try {
      await this.client().deleteRoom(room);
    } catch (error) {
      if (!notFound(error)) {
        throw new ServiceUnavailableException(
          "تعذّر إغلاق الفصل المباشر. أعد المحاولة.",
        );
      }
    }
  }

  /** Disconnects one participant. It does NOT revoke an already issued JWT. */
  async remove(room: string, identity: string) {
    try {
      await this.client().removeParticipant(room, identity);
    } catch (error) {
      if (!notFound(error))
        throw new ServiceUnavailableException("تعذّر إخراج المشارك");
    }
  }

  /** Remote mute only. Remote unmute is intentionally never offered. */
  async mute(room: string, identity: string, trackSid: string) {
    try {
      await this.client().mutePublishedTrack(room, identity, trackSid, true);
    } catch (error) {
      if (!notFound(error))
        throw new ServiceUnavailableException("تعذّر كتم المسار");
    }
  }

  /** Server fan-out of an already authorized, already persisted event. */
  async broadcast(room: string, topic: string, payload: unknown) {
    const data = new TextEncoder().encode(JSON.stringify(payload));
    try {
      await this.client().sendData(room, data, DataPacket_Kind.RELIABLE, {
        topic,
      });
    } catch {
      // Delivery is best-effort; clients also re-read history from the API.
    }
  }
}

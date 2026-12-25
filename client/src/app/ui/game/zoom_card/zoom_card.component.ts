import { AsyncPipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { map } from 'rxjs';
import { AssetPreloaderService } from '../../../services/asset_preloader_service';
import { GameInteractionService } from '../../../services/game_interaction_service';

/**
 * Displays the zoomed card preview overlay near the pointer, driven by the
 * interaction service's zoom card state.
 */
@Component({
  selector: 'app-zoom-card',
  imports: [AsyncPipe],
  templateUrl: './zoom_card.component.html',
  styleUrl: './zoom_card.component.scss'
})
export class ZoomCardComponent {
  private readonly interaction = inject(GameInteractionService);
  private readonly assetPreloader = inject(AssetPreloaderService);

  // Offset of the zoomed card from the pointer, in stage percent (400px and
  // -330px on the 2400×1350 reference stage).
  private readonly xOffsetPercent = (400 / 2400) * 100;
  private readonly yOffsetPercent = (-330 / 1350) * 100;

  readonly vm$ = this.interaction.zoomCard$.pipe(
    map(zoom => {
      if (!zoom) return undefined;
      const rawLeft = zoom.xPercent + this.xOffsetPercent * (zoom.xPercent > 50 ? -1 : 1);
      const rawTop = zoom.yPercent + this.yOffsetPercent * (zoom.yPercent < 50 ? -1 : 1);
      return {
        cardId: zoom.cardId,
        imageUrl: this.assetPreloader.getCardImageUrl(zoom.cardId),
        // Clamps keep the zoomed card's half-width (~8%) and half-height (~20%) inside the 16:9 stage
        leftPercent: Math.min(88, Math.max(12, rawLeft)),
        topPercent: Math.min(78, Math.max(22, rawTop))
      };
    })
  );
}

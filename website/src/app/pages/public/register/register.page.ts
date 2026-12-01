import { Component, OnDestroy, inject } from '@angular/core';
import {
  AbstractControl,
  AsyncValidatorFn,
  FormControl,
  FormGroup,
  ValidationErrors,
  Validators,
  FormsModule,
  ReactiveFormsModule
} from '@angular/forms';
import { ErrorStateMatcher } from '@angular/material/core';
import { Observable, Subject, catchError, finalize, map, of, switchMap, takeUntil, timer } from 'rxjs';
import AuthApiService from 'src/app/api/auth-api.service';
import OCErrorStateMatcher from '../../../components/error-state-matcher';
import { passwordStrength } from '../../../components/password-strength.validator';
import { emailFormat } from '../../../components/email-format.validator';
import { CardType } from '@shared/config/enums';
import {
  MultipleCards,
  starterDecks,
  starterDeckCardMeta,
  starterDeckNames
} from '@shared/config/starter_decks';
import { CardImageService } from 'src/app/card-image.service';
import { environment } from 'src/environments/environment';
import { MatDialog } from '@angular/material/dialog';
import { DataPrivacyPage } from '../data-privacy/data-privacy.page';
import { ContentBoxComponent } from '../../../components/content-box/content-box.component';
import { MatFormField, MatLabel, MatError, MatHint } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatRadioGroup, MatRadioButton } from '@angular/material/radio';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatButton } from '@angular/material/button';
import { MatBadge } from '@angular/material/badge';
import { RouterLink } from '@angular/router';

/** Selectable starter deck with a description derived from the shared starter-deck data. */
interface StarterDeckOption {
  value: number;
  name: string;
  description: string;
}

@Component({
  selector: 'oc-page-register',
  templateUrl: './register.page.html',
  styleUrls: ['./register.page.scss'],
  imports: [
    ContentBoxComponent,
    FormsModule,
    ReactiveFormsModule,
    MatFormField,
    MatLabel,
    MatInput,
    MatError,
    MatHint,
    MatRadioGroup,
    MatRadioButton,
    MatCheckbox,
    MatButton,
    MatBadge,
    RouterLink
  ]
})
export class RegisterPage implements OnDestroy {
  private authAPIService = inject(AuthApiService);
  private dialog = inject(MatDialog);
  protected readonly cardImage = inject(CardImageService);
  private destroy$ = new Subject<void>();

  registrationSuccessful: boolean | undefined = undefined;
  loading = false;
  registerForm: FormGroup = new FormGroup({
    username: new FormControl(
      '',
      [Validators.required, Validators.minLength(3), Validators.maxLength(20)],
      [this.usernameExistsValidator]
    ),
    password: new FormControl('', [
      Validators.required,
      Validators.minLength(8),
      Validators.maxLength(40),
      passwordStrength
    ]),
    email: new FormControl(
      '',
      [Validators.required, emailFormat, Validators.maxLength(60)],
      [this.emailExistsValidator]
    ),
    starterDeck: new FormControl('', [Validators.required]),
    dataPrivacy: new FormControl(false, [Validators.requiredTrue]),
    newsletter: new FormControl(false)
  });
  matcher: ErrorStateMatcher = new OCErrorStateMatcher();
  get username(): AbstractControl | null {
    return this.registerForm.get('username');
  }
  get password(): AbstractControl | null {
    return this.registerForm.get('password');
  }
  get email(): AbstractControl | null {
    return this.registerForm.get('email');
  }
  get starterDeck(): AbstractControl | null {
    return this.registerForm.get('starterDeck');
  }
  get dataPrivacy(): AbstractControl | null {
    return this.registerForm.get('dataPrivacy');
  }
  get newsletter(): AbstractControl | null {
    return this.registerForm.get('newsletter');
  }
  get usernameErrors(): string {
    return JSON.stringify(this.username?.errors);
  }
  get starterDeckCards(): MultipleCards[] {
    return starterDecks[this.starterDeck?.value] ?? [];
  }
  readonly starterDeckOptions: StarterDeckOption[] = starterDecks.map((deck, index) => ({
    value: index,
    name: starterDeckNames[index],
    description: this.starterDeckDescription(deck)
  }));
  private static readonly cardTypeLabels: Record<CardType, string> = {
    [CardType.Colony]: 'Kolonie',
    [CardType.Equipment]: 'Ausrüstung',
    [CardType.Hull]: 'Rumpf',
    [CardType.Infrastructure]: 'Infrastruktur',
    [CardType.Tactic]: 'Taktik',
    [CardType.Orb]: 'Himmelskörper'
  };
  private static readonly deckDescriptionTypeOrder: CardType[] = [
    CardType.Hull,
    CardType.Equipment,
    CardType.Infrastructure,
    CardType.Tactic,
    CardType.Orb,
    CardType.Colony
  ];

  /**
   * Composes a comparison description for one starter deck from the shared
   * starter-deck data: total card count, per-type counts and its most frequent card.
   * @param deck Card amounts and IDs of the deck
   * @returns German composition description, e.g. "60 Karten – Rumpf: 16, …"
   */
  private starterDeckDescription(deck: MultipleCards[]): string {
    const typeCounts = new Map<CardType, number>();
    let totalCards = 0;
    let highlight: { amount: number; name: string } | undefined;
    for (const [amount, cardId] of deck) {
      totalCards += amount;
      const meta = starterDeckCardMeta[cardId];
      if (meta) {
        typeCounts.set(meta.type, (typeCounts.get(meta.type) ?? 0) + amount);
      }
      if (!highlight || amount > highlight.amount) {
        highlight = { amount, name: meta?.name ?? `Karte ${cardId}` };
      }
    }
    const breakdown = RegisterPage.deckDescriptionTypeOrder
      .filter(type => typeCounts.has(type))
      .map(type => `${RegisterPage.cardTypeLabels[type]}: ${typeCounts.get(type)}`);
    return `${totalCards} Karten – ${breakdown.join(', ')} · u. a. ${highlight?.amount}× ${highlight?.name}`;
  }

  /**
   * Accessible title of a starter-deck card preview, e.g. "Rumpf: Kanonenboot".
   * Falls back to an ID-based label if no card metadata is available.
   * @param cardId The card ID
   */
  cardPreviewTitle(cardId: number): string {
    const meta = starterDeckCardMeta[cardId];
    return meta ? `${RegisterPage.cardTypeLabels[meta.type]}: ${meta.name}` : `Karte ${cardId}`;
  }

  /**
   * Accessible alternative text of a preview image, e.g. "Spielkarte Kanonenboot (Rumpf)".
   * Falls back to an ID-based label if no card metadata is available.
   * @param cardId The card ID
   */
  cardPreviewAlt(cardId: number): string {
    const meta = starterDeckCardMeta[cardId];
    return meta
      ? `Spielkarte ${meta.name} (${RegisterPage.cardTypeLabels[meta.type]})`
      : `Spielkarte ${cardId}`;
  }

  /**
   * Accessible name of a preview button, e.g. "Rumpf: Kanonenboot vergrößert anzeigen".
   * @param cardId The card ID
   */
  cardPreviewAriaLabel(cardId: number): string {
    return `${this.cardPreviewTitle(cardId)} vergrößert anzeigen`;
  }

  /**
   * Opens the full-size card image in the accessible image modal.
   * @param cardId The card ID whose image is shown
   */
  openCardPreview(cardId: number): void {
    this.cardImage.openImgInModal(cardId, {
      title: this.cardPreviewTitle(cardId),
      alt: this.cardPreviewAlt(cardId)
    });
  }

  /** Registers a valid account after availability checks, preventing duplicate requests. */
  submit() {
    this.registerForm.markAllAsTouched();
    if (this.registerForm.valid && !this.loading && !this.registrationSuccessful) {
      this.loading = true;
      this.registrationSuccessful = undefined;
      this.authAPIService
        .register({
          username: this.registerForm.value.username.trim(),
          password: this.registerForm.value.password,
          email: this.registerForm.value.email.trim(),
          starterDeck: this.registerForm.value.starterDeck,
          newsletter: !!this.registerForm.value.newsletter
        })
        .pipe(finalize(() => (this.loading = false)))
        .subscribe({
          next: () => (this.registrationSuccessful = true),
          error: () => {
            if (environment.stage !== 'production') console.warn('Registration request failed');
            this.registrationSuccessful = false;
          }
        });
    }
  }
  /** Opens privacy information without changing consent; Material restores trigger focus. */
  openDataPrivacy() {
    this.dialog.open(DataPrivacyPage, {
      ariaLabel: 'Datenschutzbestimmungen'
    });
  }
  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }
  private get usernameExistsValidator(): AsyncValidatorFn {
    return (control: AbstractControl): Observable<ValidationErrors | null> => {
      if (!control.value || control.invalid) {
        return of(null);
      }
      // Angular cancels the previous async validation subscription on every value change,
      // so the delay acts as a debounce while typing
      return timer(300).pipe(
        switchMap(() => this.authAPIService.checkUsernameExists(control.value)),
        map(exists => (exists ? { exists: true } : null)),
        catchError(err => {
          // A failed availability check must not block registration (the server re-checks on
          // submit), so the validator degrades to "no error"; the failure is logged with a
          // level, gated to non-production stages
          if (environment.stage !== 'production') {
            console.warn(
              `Username availability check failed with status ${err?.status}, treating username as available`
            );
          }
          return of(null);
        }),
        takeUntil(this.destroy$)
      );
    };
  }
  private get emailExistsValidator(): AsyncValidatorFn {
    return (control: AbstractControl): Observable<ValidationErrors | null> => {
      if (!control.value || control.invalid) {
        return of(null);
      }
      return timer(300).pipe(
        switchMap(() => this.authAPIService.checkEmailExists(control.value)),
        map(exists => (exists ? { exists: true } : null)),
        catchError(err => {
          // A failed availability check must not block registration (the server re-checks on
          // submit), so the validator degrades to "no error"; the failure is logged with a
          // level, gated to non-production stages
          if (environment.stage !== 'production') {
            console.warn(
              `Email availability check failed with status ${err?.status}, treating email as available`
            );
          }
          return of(null);
        }),
        takeUntil(this.destroy$)
      );
    };
  }
}

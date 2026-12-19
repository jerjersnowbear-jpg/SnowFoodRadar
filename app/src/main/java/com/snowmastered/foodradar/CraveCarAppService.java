package com.snowmastered.foodradar;

import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.location.Location;
import android.location.LocationManager;
import android.net.Uri;
import androidx.annotation.NonNull;
import androidx.car.app.CarAppService;
import androidx.car.app.CarContext;
import androidx.car.app.CarToast;
import androidx.car.app.Screen;
import androidx.car.app.Session;
import androidx.car.app.model.Action;
import androidx.car.app.model.ItemList;
import androidx.car.app.model.ListTemplate;
import androidx.car.app.model.Row;
import androidx.car.app.model.Template;
import androidx.car.app.validation.HostValidator;
import org.json.JSONArray;
import org.json.JSONObject;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Locale;

/** A driving-optimized view of the user's opted-in saved restaurant alert list. */
public final class CraveCarAppService extends CarAppService {
    @NonNull @Override
    public HostValidator createHostValidator() {
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            return HostValidator.ALLOW_ALL_HOSTS_VALIDATOR;
        }
        return new HostValidator.Builder(this)
                .addAllowedHosts(androidx.car.app.R.array.hosts_allowlist_sample)
                .build();
    }

    @NonNull @Override
    public Session onCreateSession() {
        return new Session() {
            private NearbyScreen screen;
            @NonNull @Override public Screen onCreateScreen(@NonNull Intent intent) {
                screen = new NearbyScreen(getCarContext(), intent.getStringExtra(AlertReceiver.EXTRA_PLACE));
                return screen;
            }
            @Override public void onNewIntent(@NonNull Intent intent) {
                if (screen != null) {
                    screen.selectedId = intent.getStringExtra(AlertReceiver.EXTRA_PLACE);
                    screen.invalidate();
                }
            }
        };
    }

    private static final class SavedSpot {
        final String id, name, dish;
        final double lat, lng, meters;
        SavedSpot(JSONObject p, Location fix) {
            id = p.optString("id");
            name = p.optString("name", "Saved restaurant").trim();
            dish = p.optString("dish", "").trim();
            lat = p.optDouble("lat", Double.NaN);
            lng = p.optDouble("lng", Double.NaN);
            float[] result = new float[1];
            if (fix != null && valid()) {
                Location.distanceBetween(fix.getLatitude(), fix.getLongitude(), lat, lng, result);
                meters = result[0];
            } else meters = Double.POSITIVE_INFINITY;
        }
        boolean valid() {
            return !id.isEmpty() && !name.isEmpty() && Double.isFinite(lat) && Double.isFinite(lng)
                    && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
        }
    }

    private static final class NearbyScreen extends Screen {
        String selectedId;
        NearbyScreen(CarContext context, String selectedId) {
            super(context);
            this.selectedId = selectedId;
        }

        @NonNull @Override
        public Template onGetTemplate() {
            Location fix = latestLocation();
            ArrayList<SavedSpot> spots = new ArrayList<>();
            try {
                JSONArray arr = new JSONArray(Alerts.prefs(getCarContext()).getString("places", "[]"));
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject point = arr.optJSONObject(i);
                    if (point == null) continue;
                    SavedSpot spot = new SavedSpot(point, fix);
                    if (spot.valid()) spots.add(spot);
                }
            } catch (Exception e) {
                android.util.Log.w("FoodRadar", "Could not read car alert spots", e);
            }
            // A tapped alert takes precedence; otherwise show nearest mapped spots.
            spots.sort(Comparator.comparing((SavedSpot p) -> !p.id.equals(selectedId))
                    .thenComparingDouble(p -> p.meters).thenComparing(p -> p.name));
            ItemList.Builder items = new ItemList.Builder()
                    .setNoItemsMessage("Enable nearby alerts and save mapped restaurants on your phone while parked.");
            for (int i = 0; i < Math.min(5, spots.size()); i++) {
                SavedSpot p = spots.get(i);
                String subtitle = Double.isFinite(p.meters)
                        ? String.format(Locale.US, "%.1f mi straight-line distance", p.meters / 1609.344)
                        : "Saved restaurant";
                if (!p.dish.isEmpty()) subtitle += " • " + p.dish;
                items.addItem(new Row.Builder().setTitle(p.name).addText(subtitle)
                        .setOnClickListener(() -> navigate(p)).build());
            }
            return new ListTemplate.Builder()
                    .setTitle(fix == null ? "Crave Radar saved spots" : "Crave Radar nearby")
                    .setHeaderAction(Action.APP_ICON)
                    .setSingleList(items.build()).build();
        }

        private void navigate(SavedSpot p) {
            try {
                getCarContext().startCarApp(new Intent(CarContext.ACTION_NAVIGATE,
                        Uri.parse(String.format(Locale.US, "geo:%.7f,%.7f", p.lat, p.lng))));
            } catch (RuntimeException e) {
                CarToast.makeText(getCarContext(), "Navigation unavailable", CarToast.LENGTH_SHORT).show();
            }
        }

        private Location latestLocation() {
            if (!Alerts.canUse(getCarContext())) return null;
            try {
                LocationManager lm = getCarContext().getSystemService(LocationManager.class);
                if (lm == null) return null;
                Location best = null;
                for (String provider : new String[]{LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER}) {
                    Location loc = lm.getLastKnownLocation(provider);
                    if (loc != null && loc.hasAccuracy() && loc.getAccuracy() <= 250
                            && Math.abs(System.currentTimeMillis() - loc.getTime()) <= 120_000L
                            && (best == null || loc.getTime() > best.getTime())) best = loc;
                }
                return best;
            } catch (RuntimeException e) { return null; }
        }
    }
}


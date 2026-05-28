# Cherry blossom map application


## running locally

```
npm run dev
```


## running with wrangler

``` 
npm run build
npx wrangler dev
npx wrangler deploy
```


## input files

* **vendors.json** : GeoJSON file with all vendor stalls. If there is a contiguous rows of stalls, it is stored as only one geojson feature.
* **vendors2.json** : GeoJSON file derived from vendor `vendors.json` . Use `filter-vendors.js` to create this file. It looks for stalls with dashes in them e.g. "5-8" and then breaks up the rectangle into individual stalls 5, 6, 7, 8. . The application uses this `vendors2.json` file
* **boundary.json** : GeoJSON file thatcontains the festival boundary. The app uses this to gray out the rest of the park.
* **images.json**: JSON file that contains the names of the images. For these stalls, the image will be shown instead of the GeoJSON polygon.
* **stalls.json**: Contains the name and description for each stall. Each stall has an identifier which is usually a number for vendor stalls and name e.g. "PonyRide" or "PettingZoo"

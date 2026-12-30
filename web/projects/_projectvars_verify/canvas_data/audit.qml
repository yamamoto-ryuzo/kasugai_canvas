<qgis version="3.34" styleCategories="Symbology|Labeling|Fields">
  <renderer-v2 type="singleSymbol" symbollevels="0" referencescale="-1" enableorderby="0" forceraster="0"><symbols><symbol alpha="1" name="0" type="fill" clip_to_extent="1"><layer class="SimpleFill" enabled="1" locked="0" pass="0"><Option type="Map"><Option name="color" type="QString" value="80,160,220,180"/><Option name="outline_color" type="QString" value="20,80,140,255"/><Option name="outline_width" type="QString" value="0.8"/><Option name="outline_width_unit" type="QString" value="MM"/></Option></layer></symbol></symbols></renderer-v2>
  <previewExpression>@audit_project_var</previewExpression>
  <aliases><alias field="raw" name="別名"/></aliases>
  <attributetableconfig><columns><column name="raw"/><column name="hide" hidden="1"/><column name="wfsout"/><column name="wmsout"/><column name="legacywms"/><column name="legacywfs"/></columns></attributetableconfig>
  <fieldConfiguration><field name="wfsout" configurationFlags="HideFromWfs"/><field name="wmsout" configurationFlags="HideFromWms"/></fieldConfiguration>
  <excludeAttributesWMS><attribute>legacywms</attribute></excludeAttributesWMS>
  <excludeAttributesWFS><attribute>legacywfs</attribute></excludeAttributesWFS>
</qgis>

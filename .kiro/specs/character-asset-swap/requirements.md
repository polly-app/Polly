# Requirements Document

## Introduction

This feature defines how to replace one office character, the male user avatar `Business_Male_02` ("Navy suit"), with a character from the Creative Characters Free pack. The pack sits at the top level of `~/Downloads` as `Creative_Characters_Free.blend`, `Creative_Characters_Free_fbx.zip` and `Creative_Characters_Free_glb.zip`. The contents of the pack have not been inspected yet. Only the `Business_Male_02` entry is replaced. All other characters, and all animation clips, remain unchanged.

## Glossary

- **Character_Catalog**: The `CATALOG` list in `web/src/office/characters/catalog.ts`, which maps each avatar id to a label, a GLB URL and a thumbnail URL.
- **Replaced_Character**: The catalog entry with id `Business_Male_02` and label "Navy suit", which is also the id used by `DEFAULT_USER_APPEARANCE` in `web/src/office/characters/appearance.ts`.
- **New_Character**: The single character chosen from the Creative Characters Free pack to take the place of the Replaced_Character.
- **Asset_Pack**: The three files `Creative_Characters_Free.blend`, `Creative_Characters_Free_fbx.zip` and `Creative_Characters_Free_glb.zip` in the top level of `~/Downloads`.
- **Character_Model**: The GLB file at `web/public/models/characters/<id>.glb` for a catalog entry.
- **Thumbnail**: The JPG file at `web/public/models/characters/thumbs/<id>.jpg` for a catalog entry.
- **Shared_Clips**: The male animation clips `web/public/models/characters/anims/m_<clip>.glb`, authored against Rocketbox bone names (`Bip01...`).
- **Bone_Names**: The skeleton bone names that `findBones` in `pose.ts` and the Shared_Clips use to locate and animate bones.
- **Material_Preparer**: The `prepareMaterial` function in `materials.ts`, which adjusts character materials for rendering.
- **Scratch_Folder**: A temporary folder outside the repository where the Asset_Pack files are copied and extracted for inspection.
- **Office_Scene**: The 3D office rendered by `OfficeScene.tsx` in the `office.html` surface.
- **Developer_Procedure**: The documented sequence of steps, scripts and checks that a developer or agent follows to perform the swap.
- **Typecheck**: The command `cd web && pnpm typecheck`.
- **Web_Build**: The command `make web-build`.

## Requirements

### Requirement 1: (Not built) Inspect the asset pack

**User Story:** As a developer, I want to list the contents of the Asset_Pack safely, so that I can choose the New_Character from facts instead of assumptions.

#### Acceptance Criteria

1. WHEN the Asset_Pack is inspected, THE Developer_Procedure SHALL copy the three Asset_Pack files to a Scratch_Folder before extracting any archive.
2. WHEN an archive of the Asset_Pack is listed or extracted, THE Developer_Procedure SHALL run the command with an explicit timeout of at least 300 seconds.
3. THE Developer_Procedure SHALL record, for each candidate character in the Asset_Pack, the file name, the file format, the bone names of the skeleton, the number of animation clips and the file size.
4. IF an archive cannot be listed within the timeout, THEN THE Developer_Procedure SHALL report the failing file and fall back to the `.blend` file for inspection.

### Requirement 2: (Not built) Check and store the licence

**User Story:** As a developer, I want the licence of the Asset_Pack checked and stored, so that the repository complies with the pack's terms.

#### Acceptance Criteria

1. WHEN the Asset_Pack is inspected, THE Developer_Procedure SHALL locate the licence text or the licence terms of the Asset_Pack.
2. IF the Asset_Pack licence does not permit redistribution inside a distributed macOS app, THEN THE Developer_Procedure SHALL stop the replacement and report the licence terms to the user.
3. WHEN the New_Character is added to the repository, THE Developer_Procedure SHALL store the Asset_Pack licence text in `web/public/models/characters/` in a file named `LICENSE-CreativeCharacters.txt`.

### Requirement 3: (Not built) Match the character model format

**User Story:** As a developer, I want the New_Character converted to a GLB that matches the existing characters, so that the Office_Scene renders it correctly.

#### Acceptance Criteria

1. THE Character_Model of the New_Character SHALL be a single GLB file with an embedded skeleton and embedded textures.
2. THE Character_Model of the New_Character SHALL use a scale where the character stands within 5 percent of the height of the other male characters in the Character_Catalog.
3. THE Character_Model of the New_Character SHALL place the origin at the feet of the character.
4. THE Character_Model of the New_Character SHALL face the +Z axis.
5. THE Character_Model of the New_Character SHALL use materials that the Material_Preparer processes without error.
6. WHERE the New_Character skeleton uses Bone_Names that differ from the Rocketbox Bone_Names, THE Developer_Procedure SHALL rename the bones in the Character_Model to the Rocketbox Bone_Names or retarget the Shared_Clips to the New_Character skeleton.
7. IF the New_Character skeleton lacks a bone that `findBones` requires, THEN THE Developer_Procedure SHALL report the missing bone and stop the replacement.

### Requirement 4: (Not built) Keep the catalog id

**User Story:** As a developer, I want the replacement to keep the existing catalog id, so that saved appearances and the default user appearance keep working without code changes.

#### Acceptance Criteria

1. THE Developer_Procedure SHALL write the converted New_Character to `web/public/models/characters/Business_Male_02.glb`, replacing the Replaced_Character file.
2. THE Developer_Procedure SHALL write a Thumbnail of the New_Character to `web/public/models/characters/thumbs/Business_Male_02.jpg`, replacing the existing Thumbnail.
3. WHEN the `Business_Male_02` catalog label no longer describes the New_Character, THE Developer_Procedure SHALL update the label passed to `entry("Business_Male_02", ...)` in `catalog.ts` to describe the New_Character.
4. THE Developer_Procedure SHALL keep `DEFAULT_USER_APPEARANCE.avatar` set to `Business_Male_02`.
5. THE Developer_Procedure SHALL leave every Character_Catalog entry other than the Replaced_Character, and every Shared_Clips file, unchanged.

### Requirement 5: (Not built) Local conversion path

**User Story:** As a developer, I want a repeatable conversion path for local files, so that I can redo or repeat the swap without the Rocketbox download.

#### Acceptance Criteria

1. WHERE the Asset_Pack provides a GLB that already meets Requirement 3, THE Developer_Procedure SHALL copy that GLB into place without running Blender.
2. WHERE the Asset_Pack GLB does not meet Requirement 3, THE Developer_Procedure SHALL convert the `.blend` or FBX source through Blender using a script stored in `web/scripts/characters/`.
3. THE Developer_Procedure SHALL read the Asset_Pack from a local path supplied as an argument and SHALL NOT download any file from the network.

### Requirement 6: (Not built) Verify the swap

**User Story:** As a developer, I want the swap verified, so that I know the app still builds and the New_Character looks right.

#### Acceptance Criteria

1. WHEN the replacement is complete, THE Developer_Procedure SHALL run the Typecheck and require it to finish with exit code 0.
2. WHEN the replacement is complete, THE Developer_Procedure SHALL run the Web_Build and require it to finish with exit code 0.
3. WHEN the replacement is complete, THE Developer_Procedure SHALL load the Office_Scene and confirm that the New_Character appears as the user avatar with textures applied, standing on the floor, facing the +Z direction.
4. WHEN the Office_Scene is loaded with the New_Character, THE Developer_Procedure SHALL confirm that the idle, walk and sit Shared_Clips each play without a skeleton distortion.
5. WHEN the Office_Scene is loaded in the default theme and in the Halloween theme, THE Developer_Procedure SHALL confirm that the New_Character renders in both themes.
6. WHEN a stored appearance contains the id `Business_Male_02`, THE Character_Catalog SHALL resolve that id to the New_Character through `avatarById`.
